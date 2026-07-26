import { describe, expect, it, vi } from "vitest"
import { createLiveTreeClient } from "./client"

describe("live-tree content client", () => {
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
})
