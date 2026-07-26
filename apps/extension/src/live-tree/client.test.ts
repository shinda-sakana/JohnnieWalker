import { describe, expect, it, vi } from "vitest"
import { createLiveTreeClient } from "./client"

describe("live-tree content client", () => {
  it("recaptures the same tree when a React mutation batch references a removed node", async () => {
    const initial = { treeId: "tree", version: 4, rootId: "root", title: "Doc", url: "https://example.com", nodes: { root: { id: "root", childIds: [], domPath: [], tag: "body", attributes: {}, directText: "", aggregateText: "", stats: { childCount: 0, textChars: 0 } } } }
    const refreshed = { ...initial, version: 5 }
    const diagnostics = vi.fn()
    const staleObserver = {
      start: vi.fn(), disconnect: vi.fn(),
      flush: vi.fn(async () => [{ type: "updateText", nodeId: "removed", directText: "late" }] as any),
    }
    const replacementObserver = { start: vi.fn(), disconnect: vi.fn(), flush: vi.fn(async () => []) }
    const sendMessage = vi.fn(async (message: any) => {
      if (message.type === "live-tree-initialize") return { ok: true, value: initial }
      if (message.type === "live-tree-patch") return { ok: false, error: "Live tree node not found: removed" }
      if (message.type === "live-tree-replace") return { ok: true, value: refreshed }
      return { ok: true, value: {} }
    })
    const client = createLiveTreeClient({
      navigationKey: "nav",
      capture: async () => ({ title: "Doc", url: "https://example.com", metadata: {}, root: { tag: "body" } }),
      runtime: { sendMessage }, observer: staleObserver,
      createObserver: () => replacementObserver,
      waitForRender: async () => undefined,
      diagnostic: diagnostics,
    })

    await expect(client.flush()).resolves.toMatchObject({ treeId: "tree", version: 5 })
    expect(staleObserver.disconnect).toHaveBeenCalledOnce()
    expect(replacementObserver.start).toHaveBeenCalledOnce()
    expect(diagnostics).toHaveBeenCalledWith("tree-flush-recovered", expect.objectContaining({
      treeId: "tree", previousVersion: 4, treeVersion: 5,
    }))
  })

  it("does not hide unrelated live-tree patch failures", async () => {
    const initial = { treeId: "tree", version: 1, rootId: "root", title: "Doc", url: "https://example.com", nodes: { root: { id: "root", childIds: [], domPath: [], tag: "body", attributes: {}, directText: "", aggregateText: "", stats: { childCount: 0, textChars: 0 } } } }
    const sendMessage = vi.fn(async (message: any) => message.type === "live-tree-initialize"
      ? { ok: true, value: initial }
      : { ok: false, error: "Database unavailable" })
    const client = createLiveTreeClient({
      navigationKey: "nav",
      capture: async () => ({ title: "Doc", url: "https://example.com", metadata: {}, root: { tag: "body" } }),
      runtime: { sendMessage },
      observer: { start: vi.fn(), disconnect: vi.fn(), flush: async () => [{ type: "updateText", nodeId: "root", directText: "changed" }] },
    })

    await expect(client.flush()).rejects.toThrow("Database unavailable")
    expect(sendMessage.mock.calls.some(([message]) => message.type === "live-tree-replace")).toBe(false)
  })

  it("does not throw when release runs after the extension context is invalidated", async () => {
    const client = createLiveTreeClient({
      navigationKey: "nav",
      capture: async () => ({ title: "Doc", url: "https://example.com", metadata: {}, root: { tag: "body" } }),
      runtime: {
        sendMessage() {
          throw new Error("Extension context invalidated.")
        },
      },
      observer: { start: vi.fn(), flush: async () => [], disconnect: vi.fn() },
    })

    expect(() => client.destroy()).not.toThrow()
    await Promise.resolve()
  })

  it("initializes once, flushes patches before disclosure, and disconnects", async () => {
    const sendMessage = vi.fn(async (message: any) => {
      if (message.type === "live-tree-initialize") return { ok: true, value: { treeId: "tree", nodes: {} } }
      if (message.type === "live-tree-caret-context") return { ok: true, value: { treeId: "tree", caret: {} } }
      return { ok: true, value: {} }
    })
    const disconnect = vi.fn()
    const client = createLiveTreeClient({
      navigationKey: "nav",
      capture: async () => ({ title: "Doc", url: "https://example.com/", metadata: {}, root: { tag: "body" } }),
      runtime: { sendMessage },
      observer: {
        start: vi.fn(),
        flush: async () => [{ type: "updateText", nodeId: "n", directText: "changed" }],
        disconnect,
      },
    })

    await Promise.all([client.start(), client.start()])
    await client.getCaretDisclosure({ treeId: "tree", nodeId: "n", offset: 0 })
    client.destroy()

    expect(sendMessage.mock.calls.map(([message]) => message.type)).toEqual([
      "live-tree-initialize",
      "live-tree-patch",
      "live-tree-caret-context",
      "live-tree-release",
    ])
    expect(disconnect).toHaveBeenCalledOnce()
  })

  it("reports initialization and mutation flush metadata without document content", async () => {
    const diagnostics = vi.fn()
    const state = { treeId: "tree", version: 1, rootId: "root", title: "Doc", url: "https://example.com", nodes: { root: { id: "root", childIds: [], domPath: [], tag: "body", attributes: {}, directText: "secret", aggregateText: "secret", stats: { childCount: 0, textChars: 6 } } } }
    const client = createLiveTreeClient({
      navigationKey: "nav",
      capture: async () => ({ title: "Doc", url: "https://example.com", metadata: {}, root: { tag: "body", text: "secret" } }),
      runtime: { sendMessage: async () => ({ ok: true, value: state }) },
      observer: { start: vi.fn(), flush: async () => [{ type: "updateText", nodeId: "root", directText: "changed secret" }], disconnect: vi.fn() },
      diagnostic: diagnostics,
    })
    await client.flush()
    expect(diagnostics).toHaveBeenCalledWith("tree-initialize-start", expect.anything())
    expect(diagnostics).toHaveBeenCalledWith("tree-initialize-complete", { treeId: "tree", treeVersion: 1, nodeCount: 1 })
    expect(diagnostics).toHaveBeenCalledWith("tree-flush", { treeId: "tree", treeVersion: 1, patchCount: 1 })
    expect(JSON.stringify(diagnostics.mock.calls)).not.toContain("secret")
  })

  it("expands the same tree around a caret whose DOM path was below the initial depth", async () => {
    const shallow = { treeId: "tree", version: 1, rootId: "root", title: "Doc", url: "https://example.com", nodes: { root: { id: "root", childIds: [], domPath: [], tag: "body", attributes: {}, directText: "", aggregateText: "", stats: { childCount: 0, textChars: 0 } } } }
    const expanded = { ...shallow, version: 2, nodes: { ...shallow.nodes, leaf: { id: "leaf", parentId: "root", childIds: [], domPath: [0], tag: "p", attributes: {}, directText: "hello", aggregateText: "hello", stats: { childCount: 0, textChars: 5 } } } }
    const sendMessage = vi.fn(async (message: any) => message.type === "live-tree-initialize"
      ? { ok: true, value: shallow }
      : message.type === "live-tree-patch"
        ? { ok: true, value: expanded }
        : { ok: true, value: {} })
    const client = createLiveTreeClient({
      navigationKey: "nav", capture: async () => ({ title: "Doc", url: "https://example.com", metadata: {}, root: { tag: "body" } }),
      runtime: { sendMessage }, observer: { start: vi.fn(), flush: async () => [], disconnect: vi.fn() },
      expandPath: async path => path.join(".") === "0" ? [{ type: "insertNode", parentId: "root", index: 0, node: { tag: "p", text: "hello" } }] : [],
    })
    const locator = await client.locateCaret({ locateCaretNode: () => ({ domPath: [0], offset: 5 }) } as any)
    expect(locator).toMatchObject({ treeId: "tree", nodeId: "leaf", offset: 5, mappingMode: "exact" })
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "live-tree-patch" }))
  })

  it("locates a caret after expanding a sparsely disclosed DOM child", async () => {
    const shallow = { treeId: "tree", version: 1, rootId: "root", title: "Doc", url: "https://example.com", nodes: { root: { id: "root", childIds: [], domPath: [], tag: "body", attributes: {}, directText: "", aggregateText: "", stats: { childCount: 0, textChars: 0 } } } }
    const expanded = { ...shallow, version: 2, nodes: { ...shallow.nodes, leaf: { id: "leaf", parentId: "root", domChildIndex: 669, childIds: [], domPath: [669], tag: "p", attributes: {}, directText: "hello", aggregateText: "hello", stats: { childCount: 0, textChars: 5 } } } }
    const sendMessage = vi.fn(async (message: any) => message.type === "live-tree-initialize"
      ? { ok: true, value: shallow }
      : message.type === "live-tree-patch"
        ? { ok: true, value: expanded }
        : { ok: true, value: {} })
    const client = createLiveTreeClient({
      navigationKey: "nav", capture: async () => ({ title: "Doc", url: "https://example.com", metadata: {}, root: { tag: "body" } }),
      runtime: { sendMessage }, observer: { start: vi.fn(), flush: async () => [], disconnect: vi.fn() },
      expandPath: async path => path.join(".") === "669" ? [{ type: "insertNode", parentId: "root", index: 669, node: { tag: "p", text: "hello" } }] : [],
    })

    await expect(client.locateCaret({ locateCaretNode: () => ({ domPath: [669], offset: 5 }) } as any))
      .resolves.toMatchObject({ treeId: "tree", nodeId: "leaf", offset: 5, mappingMode: "exact" })
  })

  it("falls back to the deepest stable ancestor when React remounts the caret leaf", async () => {
    const state = {
      treeId: "tree", version: 2, rootId: "root", title: "Doc", url: "https://example.com",
      nodes: {
        root: { id: "root", childIds: ["section"], domPath: [], tag: "body", attributes: {}, directText: "", aggregateText: "", stats: { childCount: 1, textChars: 0 } },
        section: { id: "section", parentId: "root", domChildIndex: 2, childIds: ["paragraph"], domPath: [2], tag: "section", attributes: {}, directText: "", aggregateText: "", stats: { childCount: 1, textChars: 0 } },
        paragraph: { id: "paragraph", parentId: "section", domChildIndex: 7, childIds: [], domPath: [2, 7], tag: "p", attributes: {}, directText: "stable block", aggregateText: "stable block", stats: { childCount: 0, textChars: 12 } },
      },
    }
    const sendMessage = vi.fn(async (message: any) => message.type === "live-tree-initialize"
      ? { ok: true, value: state }
      : message.type === "live-tree-replace"
        ? { ok: true, value: { ...state, version: 3 } }
        : { ok: true, value: state })
    const client = createLiveTreeClient({
      navigationKey: "nav",
      capture: async () => ({ title: "Doc", url: "https://example.com", metadata: {}, root: { tag: "body" } }),
      runtime: { sendMessage }, waitForRender: async () => undefined,
      createObserver: () => ({ start: vi.fn(), flush: async () => [], disconnect: vi.fn() }),
    })

    await expect(client.locateCaret({ locateCaretNode: () => ({ domPath: [2, 7, 4], offset: 9 }) } as any))
      .resolves.toMatchObject({
        treeId: "tree", nodeId: "paragraph", mappingMode: "ancestor", targetDepth: 3, matchedDepth: 2,
      })
  })

  it("recaptures the same tree once after a React remount invalidates the caret path", async () => {
    const stale = { treeId: "tree", version: 1, rootId: "root", title: "Doc", url: "https://example.com", nodes: { root: { id: "root", childIds: [], domPath: [], tag: "body", attributes: {}, directText: "", aggregateText: "", stats: { childCount: 0, textChars: 0 } } } }
    const refreshed = { ...stale, version: 2, nodes: { ...stale.nodes, leaf: { id: "leaf", parentId: "root", childIds: [], domPath: [1], tag: "p", attributes: {}, directText: "late", aggregateText: "late", stats: { childCount: 0, textChars: 4 } } } }
    const sendMessage = vi.fn(async (message: any) => message.type === "live-tree-initialize"
      ? { ok: true, value: stale }
      : message.type === "live-tree-replace"
        ? { ok: true, value: refreshed }
        : { ok: true, value: stale })
    const waitForRender = vi.fn(async () => undefined)
    const capture = vi.fn(async () => ({ title: "Doc", url: "https://example.com", metadata: {}, root: { tag: "body", children: [{ tag: "p", text: "late" }] } }))
    const observers: any[] = []
    const client = createLiveTreeClient({
      navigationKey: "nav", capture, runtime: { sendMessage }, waitForRender,
      createObserver: () => {
        const observer = { start: vi.fn(), flush: async () => [], disconnect: vi.fn() }
        observers.push(observer)
        return observer
      },
    })
    let lookup = 0
    const locator = await client.locateCaret({ locateCaretNode: () => ({ domPath: [lookup++ ? 1 : 0], offset: 4 }) } as any)
    expect(locator).toMatchObject({ treeId: "tree", nodeId: "leaf", offset: 4, mappingMode: "exact" })
    expect(waitForRender).toHaveBeenCalledOnce()
    expect(sendMessage.mock.calls.filter(([message]) => message.type === "live-tree-replace")).toHaveLength(1)
    expect(observers[0].disconnect).toHaveBeenCalledOnce()
    expect(observers[1].start).toHaveBeenCalledOnce()
  })

  it("recaptures at most once when the caret remains unmapped", async () => {
    const state = { treeId: "tree", version: 1, rootId: "root", title: "Doc", url: "https://example.com", nodes: { root: { id: "root", childIds: [], domPath: [], tag: "body", attributes: {}, directText: "", aggregateText: "", stats: { childCount: 0, textChars: 0 } } } }
    const sendMessage = vi.fn(async (_message: any) => ({ ok: true, value: state }))
    const client = createLiveTreeClient({
      navigationKey: "nav", capture: async () => ({ title: "Doc", url: "https://example.com", metadata: {}, root: { tag: "body" } }),
      runtime: { sendMessage }, waitForRender: async () => undefined,
      createObserver: () => ({ start: vi.fn(), flush: async () => [], disconnect: vi.fn() }),
    })
    expect(await client.locateCaret({ locateCaretNode: () => ({ domPath: [9], offset: 0 }) } as any)).toBeUndefined()
    expect(sendMessage.mock.calls.filter(([message]) => message.type === "live-tree-replace")).toHaveLength(1)
  })
})
