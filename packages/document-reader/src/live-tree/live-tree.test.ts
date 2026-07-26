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
  it("preserves the real DOM index of a sparsely disclosed child", () => {
    const tree = createLiveDocumentTree({
      title: "Sparse document",
      url: "https://example.com/sparse",
      metadata: {},
      root: { tag: "body" },
    })

    tree.applyPatches([
      {
        type: "insertNode",
        parentId: tree.state().rootId,
        index: 669,
        node: { tag: "p", text: "caret target" },
      },
    ])

    const target = tree.findByDomPath([669])
    expect(target).toMatchObject({
      domChildIndex: 669,
      domPath: [669],
      directText: "caret target",
    })
  })

  it("preserves nested sparse indexes and replaces a disclosure at the same index", () => {
    const tree = createLiveDocumentTree({
      title: "Nested sparse document",
      url: "https://example.com/nested-sparse",
      metadata: {},
      root: { tag: "body" },
    })
    const rootId = tree.state().rootId
    tree.applyPatches([
      { type: "insertNode", parentId: rootId, index: 669, node: { tag: "section" } },
    ])
    const section = tree.findByDomPath([669])!
    tree.applyPatches([
      { type: "insertNode", parentId: section.id, index: 42, node: { tag: "p", text: "first" } },
    ])
    const first = tree.findByDomPath([669, 42])!

    tree.applyPatches([
      { type: "insertNode", parentId: section.id, index: 42, node: { tag: "p", text: "replacement" } },
    ])

    expect(tree.findByDomPath([669, 42])).toMatchObject({ directText: "replacement" })
    expect(tree.node(first.id)).toBeUndefined()
    expect(tree.node(section.id)?.childIds).toHaveLength(1)
  })

  it("updates a moved node's sparse DOM index without replacing the tree", () => {
    const tree = createLiveDocumentTree({
      title: "Moved sparse document",
      url: "https://example.com/moved-sparse",
      metadata: {},
      root: { tag: "body" },
    })
    const rootId = tree.state().rootId
    const treeId = tree.state().treeId
    tree.applyPatches([
      { type: "insertNode", parentId: rootId, index: 5, node: { tag: "p", text: "move me" } },
    ])
    const paragraph = tree.findByDomPath([5])!

    tree.applyPatches([
      { type: "moveNode", nodeId: paragraph.id, parentId: rootId, index: 700 },
    ])

    expect(tree.state().treeId).toBe(treeId)
    expect(tree.findByDomPath([5])).toBeUndefined()
    expect(tree.findByDomPath([700])).toMatchObject({ id: paragraph.id, domChildIndex: 700 })
  })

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
