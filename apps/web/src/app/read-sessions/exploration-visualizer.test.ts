import { describe, expect, it } from "vitest"
import { domNodeLabel, nextReplayStep } from "./exploration-visualizer"
import { layoutExplorationFlow } from "./exploration-flow-layout"

describe("exploration visualizer progress", () => {
  it("starts a different session at its final step", () => {
    expect(nextReplayStep(2, 4, 7, true)).toBe(7)
  })

  it("follows new live events only while the user is at the previous end", () => {
    expect(nextReplayStep(4, 4, 6, false)).toBe(6)
    expect(nextReplayStep(2, 4, 6, false)).toBe(2)
  })

  it("clamps a historical step when the event set shrinks", () => {
    expect(nextReplayStep(5, 8, 3, false)).toBe(3)
  })

  it("renders snapshot nodes as DOM element syntax", () => {
    expect(
      domNodeLabel({
        id: "main",
        tag: "main",
        role: "article",
        label: "Knowledge",
        summary: "Text",
        childCount: 1,
      }),
    ).toBe('<main role="article" aria-label="Knowledge">')
    expect(domNodeLabel({ id: "p", tag: "p", summary: "Text", childCount: 0 })).toBe("<p>")
  })
})

describe("exploration flow layout", () => {
  it("places a DOM tree from left to right and centers parents over descendants", () => {
    const layout = layoutExplorationFlow([
      { id: "root", tag: "body", summary: "", childCount: 2, depth: 0 },
      { id: "main", parentId: "root", tag: "main", summary: "", childCount: 1, depth: 1 },
      { id: "p", parentId: "main", tag: "p", summary: "", childCount: 0, depth: 2 },
      { id: "aside", parentId: "root", tag: "aside", summary: "", childCount: 0, depth: 1 },
    ])

    const byId = new Map(layout.nodes.map(node => [node.id, node.position]))
    expect(byId.get("root")!.x).toBeLessThan(byId.get("main")!.x)
    expect(byId.get("main")!.x).toBeLessThan(byId.get("p")!.x)
    expect(byId.get("root")!.y).toBe((byId.get("p")!.y + byId.get("aside")!.y) / 2)
    expect(layout.edges.map(edge => `${edge.source}->${edge.target}`)).toEqual([
      "root->main",
      "main->p",
      "root->aside",
    ])
  })

  it("uses compact nodes for large replays while preserving every node and edge", () => {
    const nodes = Array.from({ length: 1_001 }, (_, index) => ({
      id: `node-${index}`,
      parentId: index ? `node-${Math.floor((index - 1) / 2)}` : undefined,
      tag: index ? "div" : "body",
      summary: "",
      childCount: index < 500 ? 2 : 0,
      depth: Math.floor(Math.log2(index + 1)),
    }))

    const layout = layoutExplorationFlow(nodes)
    expect(layout.compact).toBe(true)
    expect(layout.nodes).toHaveLength(1_001)
    expect(layout.edges).toHaveLength(1_000)
    expect(new Set(layout.nodes.map(node => node.id)).size).toBe(1_001)
  })
})
