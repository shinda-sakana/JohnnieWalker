import { describe, expect, it, vi } from "vitest"
import { createPageContextIndexer, type PageStructure } from "./page-context"

const documentFixture = (): PageStructure => ({
  pageTitle: "Release plan",
  activeNodeId: "details",
  caretBefore: "Implementation is ready, next ",
  caretAfter: "will be scheduled.",
  nodes: [
    { id: "intro", path: ["Release plan", "Introduction"], text: "Project background" },
    { id: "details", path: ["Release plan", "Details"], text: "Implementation is ready" },
    { id: "risks", path: ["Release plan", "Risks"], text: "No blocking risk" },
  ],
})

describe("page context indexer", () => {
  it("builds a bounded tab-scoped snapshot and patches active edits immediately", () => {
    let page = documentFixture()
    const indexer = createPageContextIndexer({ readDocument: () => page })

    indexer.start()
    const initial = indexer.snapshot()
    expect(initial).toMatchObject({
      version: 1,
      pageTitle: "Release plan",
      activePath: ["Release plan", "Details"],
      caretNeighborhood: {
        before: "Implementation is ready, next ",
        after: "will be scheduled.",
      },
    })
    expect(initial.outline).toEqual([
      ["Release plan", "Introduction"],
      ["Release plan", "Details"],
      ["Release plan", "Risks"],
    ])

    indexer.applyEdit({ nodeId: "details", text: "Implementation and tests are ready" })
    expect(indexer.snapshot()).toMatchObject({
      version: 2,
      activeSummary: "Implementation and tests are ready",
      recentEdits: [expect.objectContaining({ nodeId: "details" })],
    })

    page = documentFixture()
  })

  it("debounces dirty reconciliation and reports whether active context changed", () => {
    vi.useFakeTimers()
    let page = documentFixture()
    const changes: boolean[] = []
    const indexer = createPageContextIndexer({
      readDocument: () => page,
      debounceMs: 50,
      onVersion: change => changes.push(change.affectsActiveContext),
    })
    indexer.start()

    page = {
      ...page,
      nodes: page.nodes.map(node =>
        node.id === "risks" ? { ...node, text: "A remote risk changed" } : node,
      ),
    }
    indexer.markDirty("risks")
    indexer.markDirty("risks")
    vi.advanceTimersByTime(49)
    expect(indexer.snapshot().version).toBe(1)
    vi.advanceTimersByTime(1)
    expect(indexer.snapshot().version).toBe(2)
    expect(changes.at(-1)).toBe(false)

    page = { ...page, caretBefore: "The active caret context changed" }
    indexer.markDirty("details")
    vi.advanceTimersByTime(50)
    expect(changes.at(-1)).toBe(true)
    vi.useRealTimers()
  })

  it("rebuilds when a stable node disappears and caps recent edits", () => {
    let page = documentFixture()
    const indexer = createPageContextIndexer({ readDocument: () => page, recentEditLimit: 2 })
    indexer.start()
    indexer.applyEdit({ nodeId: "details", text: "one" })
    indexer.applyEdit({ nodeId: "details", text: "two" })
    indexer.applyEdit({ nodeId: "details", text: "three" })
    expect(indexer.snapshot().recentEdits.map(edit => edit.text)).toEqual(["two", "three"])

    page = { ...page, activeNodeId: "intro", nodes: page.nodes.filter(node => node.id !== "details") }
    indexer.reconcile()
    expect(indexer.snapshot().nodes.some(node => node.id === "details")).toBe(false)
    expect(indexer.snapshot().activePath).toEqual(["Release plan", "Introduction"])
  })
})
