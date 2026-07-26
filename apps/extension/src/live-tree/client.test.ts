import { describe, expect, it, vi } from "vitest"
import { createLiveTreeClient } from "./client"

describe("live-tree content client", () => {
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
    expect(locator).toEqual({ treeId: "tree", nodeId: "leaf", offset: 5 })
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "live-tree-patch" }))
  })
})
