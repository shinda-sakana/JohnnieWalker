import { describe, expect, it } from "vitest"
import { createTabTreeRegistry, type TreeSessionStorage } from "./tab-tree-host"
import { createLiveTreeMessageHandler } from "./messages"

const storage: TreeSessionStorage = {
  async get() { return undefined },
  async set() {},
  async remove() {},
}

describe("live-tree background messages", () => {
  it("uses sender tab and frame identity and returns disclosures", async () => {
    const registry = createTabTreeRegistry({ storage })
    const handle = createLiveTreeMessageHandler(registry)
    const initialized = await handle({
      tabId: 12,
      frameId: 4,
      message: {
        type: "live-tree-initialize",
        navigationKey: "nav",
        capture: {
          title: "Doc",
          url: "https://example.com/",
          metadata: {},
          root: { tag: "body", children: [{ tag: "p", text: "hello" }] },
        },
      },
    })
    expect(initialized.treeId).toBeTruthy()

    const paragraph = Object.values((await registry.export(12))!.nodes).find(node => node.tag === "p")!
    const context = await handle({
      tabId: 12,
      frameId: 4,
      message: {
        type: "live-tree-caret-context",
        locator: { treeId: initialized.treeId, nodeId: paragraph.id, offset: 3 },
      },
    })
    expect(context.caret).toEqual({ before: "hel", after: "lo" })
  })

  it("detaches a frame without releasing the tab-owned tree", async () => {
    const registry = createTabTreeRegistry({ storage })
    const handle = createLiveTreeMessageHandler(registry)
    await handle({
      tabId: 2,
      frameId: 0,
      message: {
        type: "live-tree-initialize",
        navigationKey: "nav",
        capture: { title: "Doc", url: "https://example.com/", metadata: {}, root: { tag: "body" } },
      },
    })
    await handle({ tabId: 2, frameId: 0, message: { type: "live-tree-release" } })
    expect(await registry.export(2)).toBeDefined()
  })

  it("routes an in-place tree replacement with sender identity", async () => {
    const registry = createTabTreeRegistry({ storage })
    const handle = createLiveTreeMessageHandler(registry)
    const initial = await handle({
      tabId: 3,
      frameId: 0,
      message: { type: "live-tree-initialize", navigationKey: "nav", capture: { title: "Doc", url: "https://example.com/", metadata: {}, root: { tag: "body" } } },
    })
    const refreshed = await handle({
      tabId: 3,
      frameId: 0,
      message: { type: "live-tree-replace", navigationKey: "nav", capture: { title: "Doc", url: "https://example.com/", metadata: {}, root: { tag: "body", children: [{ tag: "p", text: "late" }] } } },
    })
    expect(refreshed.treeId).toBe(initial.treeId)
    expect(Object.values(refreshed.nodes).some((node: any) => node.directText === "late")).toBe(true)
  })
})
