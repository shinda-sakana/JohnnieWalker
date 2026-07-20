import { describe, expect, it } from "vitest"
import { buildExplorationReplay, explorationStateAt } from "./exploration-tree"

const nodes = [
  { id: "root", tag: "body", summary: "", childCount: 2 },
  { id: "main", parentId: "root", tag: "main", role: "main", summary: "Article", childCount: 1 },
  { id: "paragraph", parentId: "main", tag: "p", summary: "Evidence", childCount: 0 },
  { id: "aside", parentId: "root", tag: "aside", summary: "Related", childCount: 0 },
]

describe("document exploration replay", () => {
  it("orders events and reveals only explored nodes with their ancestors", () => {
    const replay = buildExplorationReplay(nodes, [
      {
        id: 2,
        type: "read_content",
        input: { nodeId: "paragraph" },
        outputSummary: "content",
        nodeIds: ["paragraph"],
        characters: 10,
        createdAt: 20,
      },
      {
        id: 1,
        type: "search_snapshot",
        input: { query: "related" },
        outputSummary: JSON.stringify([{ nodeId: "aside", snippet: "Related" }]),
        nodeIds: [],
        characters: 10,
        createdAt: 10,
      },
    ])

    expect(explorationStateAt(replay, 0).nodes.map(node => node.id)).toEqual(["root"])
    expect(explorationStateAt(replay, 1).nodes).toMatchObject([
      { id: "root" },
      { id: "aside", searchHit: true, current: true },
    ])
    expect(explorationStateAt(replay, 2).nodes).toMatchObject([
      { id: "root" },
      { id: "main", exposed: true },
      { id: "paragraph", read: true, current: true, visits: 1, firstStep: 2 },
      { id: "aside", searchHit: true },
    ])
  })

  it("marks repeated final evidence visits and clamps the requested step", () => {
    const replay = buildExplorationReplay(nodes, [
      {
        id: 1,
        type: "read_content",
        input: { nodeId: "paragraph" },
        outputSummary: "content",
        nodeIds: ["paragraph"],
        characters: 10,
        createdAt: 10,
      },
      {
        id: 2,
        type: "finish_reading",
        input: { nodeIds: ["paragraph"], rationale: "enough" },
        outputSummary: "accepted",
        nodeIds: ["paragraph"],
        characters: 8,
        createdAt: 20,
      },
    ])

    const state = explorationStateAt(replay, 99)
    expect(state.step).toBe(2)
    expect(state.nodes.find(node => node.id === "paragraph")).toMatchObject({
      read: true,
      evidence: true,
      current: true,
      visits: 2,
      firstStep: 1,
    })
  })

  it("reveals the exact snapshot DOM subtree returned by read_content", () => {
    const replay = buildExplorationReplay(nodes, [
      {
        id: 1,
        type: "read_content",
        input: { nodeId: "main" },
        outputSummary: "Article\nEvidence",
        nodeIds: ["main"],
        characters: 16,
        createdAt: 10,
      },
    ])

    expect(explorationStateAt(replay, 1).nodes).toMatchObject([
      { id: "root", childCount: 2 },
      { id: "main", parentId: "root", read: true, visits: 1 },
      { id: "paragraph", parentId: "main", read: true, visits: 0 },
    ])
    expect(explorationStateAt(replay, 1).nodes.map(node => node.id)).not.toContain("aside")
  })

  it("keeps explicit missing node IDs under a stable unknown branch", () => {
    const replay = buildExplorationReplay(nodes, [
      {
        id: 1,
        type: "read_content",
        input: { nodeId: "legacy-node" },
        outputSummary: "legacy",
        nodeIds: ["legacy-node"],
        characters: 6,
        createdAt: 10,
      },
    ])

    expect(explorationStateAt(replay, 1).nodes).toMatchObject([
      { id: "root" },
      { id: "__unknown__", parentId: "root" },
      { id: "legacy-node", parentId: "__unknown__", read: true },
    ])
  })

  it("does not mistake semantic region IDs for DOM nodes", () => {
    const replay = buildExplorationReplay(nodes, [
      {
        id: 1,
        type: "inspect_region",
        input: { regionId: "region-body", depth: 2 },
        outputSummary: '<main id="main"><p id="paragraph">Evidence</p></main>',
        nodeIds: [],
        characters: 58,
        createdAt: 10,
      },
    ])

    const state = explorationStateAt(replay, 1)
    expect(state.nodes.map(node => node.id)).toEqual(["root", "main", "paragraph"])
    expect(state.nodes.some(node => node.tag === "unknown")).toBe(false)
  })
})
