import {
  buildCaretDisclosure,
  buildInitialDisclosure,
  createLiveDocumentTree,
  restoreLiveDocumentTree,
  type CaptureDocument,
  type LiveDocumentTree,
  type LiveTreePatch,
  type LiveTreeState,
} from "@browser-distill/document-reader"

export type TreeSessionStorage = {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
  remove(key: string): Promise<void>
}

type StoredTabTree = {
  navigationKey: string
  frameNavigationKeys: Record<string, string>
  state: LiveTreeState
}

type TabTreeEntry = {
  navigationKey: string
  frameNavigationKeys: Map<number, string>
  tree: LiveDocumentTree
}

type InitializeInput = {
  tabId: number
  frameId: number
  navigationKey: string
  capture: CaptureDocument
}

type PatchInput = {
  tabId: number
  frameId?: number
  navigationKey: string
  patches: LiveTreePatch[]
}

type ReplaceInput = InitializeInput

const storageKey = (tabId: number) => `live-document-tree:${tabId}`

function isStoredTabTree(value: unknown): value is StoredTabTree {
  if (!value || typeof value !== "object") return false
  const candidate = value as Partial<StoredTabTree>
  return typeof candidate.navigationKey === "string" &&
    Boolean(candidate.frameNavigationKeys && typeof candidate.frameNavigationKeys === "object") &&
    Boolean(candidate.state && typeof candidate.state === "object")
}

export function createTabTreeRegistry({ storage }: { storage: TreeSessionStorage }) {
  const entries = new Map<number, TabTreeEntry>()
  const queues = new Map<number, Promise<void>>()

  const serialize = async <T>(tabId: number, operation: () => Promise<T>): Promise<T> => {
    const previous = queues.get(tabId) ?? Promise.resolve()
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const tail = previous.then(() => gate)
    queues.set(tabId, tail)
    await previous
    try {
      return await operation()
    } finally {
      release()
      if (queues.get(tabId) === tail) queues.delete(tabId)
    }
  }

  const hydrate = async (tabId: number) => {
    const existing = entries.get(tabId)
    if (existing) return existing
    const stored = await storage.get(storageKey(tabId))
    if (!isStoredTabTree(stored)) return undefined
    const restored: TabTreeEntry = {
      navigationKey: stored.navigationKey,
      frameNavigationKeys: new Map(Object.entries(stored.frameNavigationKeys).map(([id, key]) => [Number(id), key])),
      tree: restoreLiveDocumentTree(stored.state),
    }
    entries.set(tabId, restored)
    return restored
  }

  const persist = async (tabId: number, entry: TabTreeEntry) => {
    const stored: StoredTabTree = {
      navigationKey: entry.navigationKey,
      frameNavigationKeys: Object.fromEntries(entry.frameNavigationKeys),
      state: entry.tree.state(),
    }
    await storage.set(storageKey(tabId), stored)
  }

  return {
    initialize(input: InitializeInput) {
      return serialize(input.tabId, async () => {
        let entry = await hydrate(input.tabId)
        if (!entry || (input.frameId === 0 && entry.navigationKey !== input.navigationKey)) {
          entry = {
            navigationKey: input.navigationKey,
            frameNavigationKeys: new Map([[input.frameId, input.navigationKey]]),
            tree: createLiveDocumentTree(input.capture),
          }
          entries.set(input.tabId, entry)
        } else {
          if (input.frameId === 0 && entry.navigationKey !== input.navigationKey)
            throw new Error("stale navigation")
          entry.frameNavigationKeys.set(input.frameId, input.navigationKey)
        }
        await persist(input.tabId, entry)
        return entry.tree.state()
      })
    },
    patch(input: PatchInput) {
      return serialize(input.tabId, async () => {
        const entry = await hydrate(input.tabId)
        if (!entry) throw new Error("live document tree is not initialized")
        const frameId = input.frameId ?? 0
        if (entry.frameNavigationKeys.get(frameId) !== input.navigationKey) throw new Error("stale navigation")
        const state = entry.tree.applyPatches(input.patches)
        await persist(input.tabId, entry)
        return state
      })
    },
    replace(input: ReplaceInput) {
      return serialize(input.tabId, async () => {
        const entry = await hydrate(input.tabId)
        if (!entry) throw new Error("live document tree is not initialized")
        if (entry.frameNavigationKeys.get(input.frameId) !== input.navigationKey) throw new Error("stale navigation")
        const state = entry.tree.refreshDocument(input.capture)
        await persist(input.tabId, entry)
        return state
      })
    },
    export(tabId: number) {
      return serialize(tabId, async () => (await hydrate(tabId))?.tree.state())
    },
    initialContext(tabId: number) {
      return serialize(tabId, async () => {
        const entry = await hydrate(tabId)
        if (!entry) throw new Error("live document tree is not initialized")
        return buildInitialDisclosure(entry.tree.state(), 3)
      })
    },
    caretContext(tabId: number, locator: Parameters<typeof buildCaretDisclosure>[1]) {
      return serialize(tabId, async () => {
        const entry = await hydrate(tabId)
        if (!entry) throw new Error("live document tree is not initialized")
        return buildCaretDisclosure(entry.tree.state(), locator)
      })
    },
    release(tabId: number) {
      return serialize(tabId, async () => {
        entries.delete(tabId)
        await storage.remove(storageKey(tabId))
      })
    },
    detachFrame(tabId: number, frameId: number) {
      return serialize(tabId, async () => {
        const entry = await hydrate(tabId)
        if (!entry) return
        entry.frameNavigationKeys.delete(frameId)
        await persist(tabId, entry)
      })
    },
    size: () => entries.size,
  }
}

export type TabTreeRegistry = ReturnType<typeof createTabTreeRegistry>
