import type { CaptureDocument, CaretLocator, LiveTreePatch, LiveTreeState } from "@browser-distill/document-reader"
import type { LiveTreeMessage } from "./messages"
import type { LiveMutationObserver } from "./dom-observer"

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
}) {
  let startPromise: Promise<LiveTreeState> | undefined
  let state: LiveTreeState | undefined
  let destroyed = false
  let observer: LiveMutationObserver | undefined = options.observer

  const start = () => {
    if (!startPromise) startPromise = options.capture()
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
        return value
      })
    return startPromise
  }

  const flush = async () => {
    await start()
    const patches: LiveTreePatch[] = await observer!.flush()
    if (patches.length) state = await unwrap(options.runtime.sendMessage({
      type: "live-tree-patch",
      navigationKey: options.navigationKey,
      patches,
    }))
    return state!
  }

  return {
    start,
    flush,
    state: () => state,
    async getCaretDisclosure(locator: CaretLocator) {
      await flush()
      return unwrap(options.runtime.sendMessage({ type: "live-tree-caret-context", locator }))
    },
    destroy() {
      if (destroyed) return
      destroyed = true
      observer?.disconnect()
      void options.runtime.sendMessage({ type: "live-tree-release" })
    },
  }
}

export type LiveTreeClient = ReturnType<typeof createLiveTreeClient>
