import { describe, expect, it } from "vitest"
import { buildCaretDisclosure, buildInitialDisclosure } from "./disclosure"
import { createLiveDocumentTree } from "./live-tree"

const capture = {
  title: "Design notes",
  url: "https://example.com/doc",
  metadata: {},
  root: {
    tag: "body",
    children: [
      {
        tag: "main",
        role: "main",
        children: [
          { tag: "h1", text: "Architecture" },
          {
            tag: "section",
            attributes: { "aria-label": "Details" },
            children: [
              { tag: "p", text: "before after" },
              { tag: "p", text: "next paragraph" },
              { tag: "div", children: [{ tag: "span", text: "depth four" }] },
            ],
          },
        ],
      },
    ],
  },
}

describe("live document tree", () => {
  it("applies patches without replacing the tree identity", () => {
    const tree = createLiveDocumentTree(capture)
    const treeId = tree.state().treeId
    const paragraph = tree.findByDomPath([0, 1, 0])!

    tree.applyPatches([
      { type: "updateText", nodeId: paragraph.id, directText: "updated text" },
      {
        type: "insertNode",
        parentId: paragraph.id,
        index: 0,
        node: { tag: "strong", text: "important" },
      },
    ])

    expect(tree.state().treeId).toBe(treeId)
    expect(tree.state().version).toBe(2)
    expect(tree.node(paragraph.id)).toMatchObject({
      directText: "updated text",
      stats: { childCount: 1, textChars: 22 },
    })
  })

  it("commits a patch batch atomically", () => {
    const tree = createLiveDocumentTree(capture)
    const paragraph = tree.findByDomPath([0, 1, 0])!

    expect(() =>
      tree.applyPatches([
        { type: "updateText", nodeId: paragraph.id, directText: "must roll back" },
        { type: "removeNode", nodeId: "missing" },
      ]),
    ).toThrow("Live tree node not found: missing")
    expect(tree.node(paragraph.id)?.directText).toBe("before after")
    expect(tree.state().version).toBe(1)
  })

  it("changes identity only when the document is replaced", () => {
    const tree = createLiveDocumentTree(capture)
    const previous = tree.state().treeId
    tree.replaceDocument({ ...capture, url: "https://example.com/next" })
    expect(tree.state().treeId).not.toBe(previous)
    expect(tree.state().version).toBe(1)
  })

  it("discloses three levels initially and caret-related structure dynamically", () => {
    const tree = createLiveDocumentTree(capture)
    const paragraph = tree.findByDomPath([0, 1, 0])!
    const initial = buildInitialDisclosure(tree.state(), 3)
    const caret = buildCaretDisclosure(tree.state(), {
      treeId: tree.state().treeId,
      nodeId: paragraph.id,
      offset: 6,
    })

    expect(initial.nodes.every(node => node.depth <= 3)).toBe(true)
    expect(initial.nodes.some(node => node.omittedChildCount === 1)).toBe(true)
    expect(caret).toMatchObject({
      activeNodeId: paragraph.id,
      caret: { before: "before", after: " after" },
    })
    expect(caret.ancestors.map(node => [node.tag, node.role])).toEqual([
      ["body", undefined],
      ["main", "main"],
      ["section", undefined],
    ])
    expect(caret.followingSiblings[0]).toMatchObject({ directText: "next paragraph" })
  })
})
