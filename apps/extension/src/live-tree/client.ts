import type { CaptureDocument, CaretLocator, LiveTreePatch, LiveTreeState } from "@browser-distill/document-reader"
import type { LiveTreeMessage } from "./messages"
import type { LiveMutationObserver } from "./dom-observer"
import type { EditorAdapter } from "../completion/editor"

type RuntimeLike = {
  sendMessage(message: LiveTreeMessage): Promise<{ ok: boolean; value?: any; error?: string }>
}

const unwrap = async <T>(request: Promise<{ ok: boolean; value?: T; error?: string }>): Promise<T> => {
  const response = await request
  if (!response.ok) throw new Error(response.error ?? "Live tree request failed")
  return response.value as T
}

export function createLiveTreeClient(options: {
  navigationKey: string
  capture: () => Promise<CaptureDocument>
  runtime: RuntimeLike
  observer?: LiveMutationObserver
  createObserver?: (state: LiveTreeState) => LiveMutationObserver
  expandPath?: (domPath: number[], state: LiveTreeState) => Promise<LiveTreePatch[]>
  waitForRender?: () => Promise<void>
  onRefresh?: (event: "start" | "complete", data: Record<string, unknown>) => void
  diagnostic?: (name: string, data: Record<string, unknown>) => void
}) {
  let startPromise: Promise<LiveTreeState> | undefined
  let state: LiveTreeState | undefined
  let destroyed = false
  let observer: LiveMutationObserver | undefined = options.observer
  const diagnostic = (name: string, data: Record<string, unknown>) => {
    try { options.diagnostic?.(name, data) } catch {}
  }

  const start = () => {
    if (!startPromise) {
      diagnostic("tree-initialize-start", { navigationKey: options.navigationKey })
      startPromise = options.capture()
      .then(capture => unwrap<LiveTreeState>(options.runtime.sendMessage({
        type: "live-tree-initialize",
        navigationKey: options.navigationKey,
        capture,
      })))
      .then(value => {
        state = value
        observer ??= options.createObserver?.(value)
        if (!observer) throw new Error("Live tree observer is unavailable")
        observer.start()
        diagnostic("tree-initialize-complete", {
          treeId: value.treeId, treeVersion: value.version, nodeCount: Object.keys(value.nodes).length,
        })
        return value
      })
      .catch(error => {
        diagnostic("tree-initialize-failure", { message: error instanceof Error ? error.message : String(error) })
        throw error
      })
    }
    return startPromise
  }

  const recapture = async (current: LiveTreeState, waitForRender = false) => {
    if (waitForRender)
      await (options.waitForRender?.() ?? new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
    const capture = await options.capture()
    const refreshed = await unwrap<LiveTreeState>(options.runtime.sendMessage({
      type: "live-tree-replace", navigationKey: options.navigationKey, capture,
    }))
    if (refreshed.treeId !== current.treeId)
      throw new Error("Live tree identity changed during same-tab recapture")
    state = refreshed
    observer?.disconnect()
    observer = options.createObserver?.(refreshed) ?? observer
    observer?.start()
    return refreshed
  }

  const flush = async () => {
    await start()
    const patches: LiveTreePatch[] = await observer!.flush()
    if (patches.length) {
      const previous = state!
      try {
        state = await unwrap(options.runtime.sendMessage({
          type: "live-tree-patch",
          navigationKey: options.navigationKey,
          patches,
        }))
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (!message.includes("Live tree node not found:")) throw error
        state = await recapture(previous, true)
        diagnostic("tree-flush-recovered", {
          treeId: state.treeId,
          previousVersion: previous.version,
          treeVersion: state.version,
          nodeCount: Object.keys(state.nodes).length,
        })
      }
    }
    diagnostic("tree-flush", {
      treeId: state!.treeId, treeVersion: state!.version, patchCount: patches.length,
    })
    return state!
  }

  return {
    start,
    flush,
    state: () => state,
    async locateCaret(adapter: EditorAdapter) {
      let current = await flush()
      let lastLocation: { domPath: number[]; offset: number } | undefined
      const locate = async () => {
        const location = adapter.locateCaretNode?.()
        if (!location) return undefined
        lastLocation = location
        const find = () => Object.values(current.nodes).find(candidate =>
          candidate.domPath.length === location.domPath.length &&
          candidate.domPath.every((part, index) => part === location.domPath[index]))
        let node = find()
        for (let attempt = 0; !node && options.expandPath && attempt < 8; attempt += 1) {
          const patches = await options.expandPath(location.domPath, current)
          if (!patches.length) break
          current = await unwrap(options.runtime.sendMessage({
            type: "live-tree-patch", navigationKey: options.navigationKey, patches,
          }))
          state = current
          node = find()
        }
        if (!node) return undefined
        const maximumOffset = Array.from(node.directText).length
        return {
          treeId: current.treeId,
          nodeId: node.id,
          offset: Math.min(location.offset, maximumOffset),
          mappingMode: "exact" as const,
          targetDepth: location.domPath.length,
          matchedDepth: node.domPath.length,
        }
      }
      const existing = await locate()
      if (existing) return existing

      options.onRefresh?.("start", { treeVersion: current.version })
      diagnostic("tree-refresh-start", { treeId: current.treeId, treeVersion: current.version })
      current = await recapture(current, true)
      options.onRefresh?.("complete", { treeVersion: current.version, nodeCount: Object.keys(current.nodes).length })
      diagnostic("tree-refresh-complete", { treeId: current.treeId, treeVersion: current.version, nodeCount: Object.keys(current.nodes).length })
      const refreshed = await locate()
      if (refreshed) return refreshed
      if (!lastLocation) return undefined
      const ancestor = Object.values(current.nodes)
        .filter(node => node.domPath.length > 0 && node.domPath.length < lastLocation!.domPath.length &&
          node.domPath.every((part, index) => part === lastLocation!.domPath[index]))
        .sort((left, right) => right.domPath.length - left.domPath.length)[0]
      if (!ancestor) return undefined
      return {
        treeId: current.treeId,
        nodeId: ancestor.id,
        offset: Math.min(lastLocation.offset, Array.from(ancestor.directText).length),
        mappingMode: "ancestor" as const,
        targetDepth: lastLocation.domPath.length,
        matchedDepth: ancestor.domPath.length,
      }
    },
    async getInitialDisclosure() {
      await flush()
      return unwrap(options.runtime.sendMessage({ type: "live-tree-initial-context" }))
    },
    async getCaretDisclosure(locator: CaretLocator) {
      await flush()
      return unwrap(options.runtime.sendMessage({ type: "live-tree-caret-context", locator }))
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      observer?.disconnect()
      try {
        void options.runtime.sendMessage({ type: "live-tree-release" }).catch(() => undefined)
      } catch {
        // Chrome throws synchronously when a previously injected content
        // script outlives an extension reload. Cleanup must remain best-effort.
      }
    },
  }
}

export type LiveTreeClient = ReturnType<typeof createLiveTreeClient>
