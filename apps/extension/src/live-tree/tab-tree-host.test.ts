import { describe, expect, it } from "vitest"
import { createTabTreeRegistry, type TreeSessionStorage } from "./tab-tree-host"

const capture = (url = "https://example.com/doc") => ({
  title: "Document",
  url,
  metadata: {},
  root: { tag: "body", children: [{ tag: "p", text: "hello world" }] },
})

function memoryStorage(): TreeSessionStorage & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>()
  return {
    values,
    async get(key) { return values.get(key) },
    async set(key, value) { values.set(key, structuredClone(value)) },
    async remove(key) { values.delete(key) },
  }
}

describe("tab live-tree registry", () => {
  it("owns one tree per tab rather than one per frame", async () => {
    const registry = createTabTreeRegistry({ storage: memoryStorage() })
    const top = await registry.initialize({ tabId: 7, frameId: 0, navigationKey: "nav-1", capture: capture() })
    const frame = await registry.initialize({ tabId: 7, frameId: 3, navigationKey: "frame-nav", capture: capture() })
    const other = await registry.initialize({ tabId: 8, frameId: 0, navigationKey: "nav-2", capture: capture("https://other.test/") })

    expect(frame.treeId).toBe(top.treeId)
    expect(other.treeId).not.toBe(top.treeId)
    expect(registry.size()).toBe(2)
  })

  it("restores the same tree identity after a service-worker restart", async () => {
    const storage = memoryStorage()
    const first = createTabTreeRegistry({ storage })
    const initialized = await first.initialize({ tabId: 4, frameId: 0, navigationKey: "nav", capture: capture() })
    const nodeId = Object.values(initialized.nodes).find(node => node.tag === "p")!.id
    await first.patch({ tabId: 4, navigationKey: "nav", patches: [{ type: "updateText", nodeId, directText: "updated" }] })

    const restored = createTabTreeRegistry({ storage })
    const exported = await restored.export(4)
    expect(exported?.treeId).toBe(initialized.treeId)
    expect(exported?.version).toBe(2)
    expect(exported?.nodes[nodeId].directText).toBe("updated")
  })

  it("serializes concurrent patches and rejects stale navigation", async () => {
    const registry = createTabTreeRegistry({ storage: memoryStorage() })
    const state = await registry.initialize({ tabId: 2, frameId: 0, navigationKey: "current", capture: capture() })
    const nodeId = Object.values(state.nodes).find(node => node.tag === "p")!.id
    await Promise.all([
      registry.patch({ tabId: 2, navigationKey: "current", patches: [{ type: "updateText", nodeId, directText: "one" }] }),
      registry.patch({ tabId: 2, navigationKey: "current", patches: [{ type: "updateText", nodeId, directText: "two" }] }),
    ])
    expect((await registry.export(2))?.version).toBe(3)
    await expect(registry.patch({ tabId: 2, navigationKey: "old", patches: [] })).rejects.toThrow("stale navigation")
  })

  it("replaces only on a new top-frame navigation and releases removed tabs", async () => {
    const storage = memoryStorage()
    const registry = createTabTreeRegistry({ storage })
    const first = await registry.initialize({ tabId: 9, frameId: 0, navigationKey: "first", capture: capture() })
    const next = await registry.initialize({ tabId: 9, frameId: 0, navigationKey: "next", capture: capture("https://example.com/next") })
    expect(next.treeId).not.toBe(first.treeId)
    await registry.release(9)
    expect(await registry.export(9)).toBeUndefined()
  })

  it("refreshes a React-remounted document in the existing tab tree", async () => {
    const registry = createTabTreeRegistry({ storage: memoryStorage() })
    const first = await registry.initialize({ tabId: 10, frameId: 0, navigationKey: "nav", capture: capture() })

    const refreshed = await registry.replace({
      tabId: 10,
      frameId: 0,
      navigationKey: "nav",
      capture: {
        ...capture(),
        root: { tag: "body", children: [{ tag: "main", children: [{ tag: "p", text: "mounted later" }] }] },
      },
    })

    expect(refreshed.treeId).toBe(first.treeId)
    expect(refreshed.version).toBe(first.version + 1)
    expect(Object.values(refreshed.nodes).some(node => node.directText === "mounted later")).toBe(true)
    expect(registry.size()).toBe(1)
  })
})
