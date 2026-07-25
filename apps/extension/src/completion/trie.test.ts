import { describe, expect, it } from "vitest"
import { buildTrie, listCompressedEdges, mergeCandidates, selectEdge } from "./trie"

describe("completion trie", () => {
  it("enumerates every branch and sorts longer compressed edges first", () => {
    const root = buildTrie([
      "项目进入验证阶段",
      "项目进入交付阶段",
      "风险同步登记",
      "先确认假设",
    ])

    expect(listCompressedEdges(root).map(edge => edge.text)).toEqual([
      "风险同步登记",
      "先确认假设",
      "项目进入",
    ])
  })

  it("compresses by Unicode code point and stops before a branch", () => {
    const edges = listCompressedEdges(buildTrie(["😀继续工作", "😀继续验证"]))

    expect(edges).toHaveLength(1)
    expect(edges[0].text).toBe("😀继续")
    expect(listCompressedEdges(edges[0].endpoint).map(edge => edge.text)).toEqual(["工作", "验证"])
  })

  it("stops compression at a complete candidate prefix", () => {
    const edges = listCompressedEdges(buildTrie(["继续", "继续工作"]))

    expect(edges[0].text).toBe("继续")
    expect(edges[0].endpoint.terminal).toBe(true)
  })

  it("promotes only the selected subtree and merges new continuations", () => {
    const root = buildTrie(["甲方案继续", "乙方案继续"])
    const chosen = listCompressedEdges(root).find(edge => edge.text === "甲方案继续")!
    const selected = selectEdge(root, chosen.id)
    const merged = mergeCandidates(selected.root, ["扩展一", "扩展二"])

    expect(selected.insertedText).toBe("甲方案继续")
    const [extension] = listCompressedEdges(merged)
    expect(extension.text).toBe("扩展")
    expect(listCompressedEdges(extension.endpoint).map(edge => edge.text)).toEqual(["一", "二"])
  })

  it("keeps stable edge ids and uses source rank before lexical order", () => {
    const root = buildTrie(["乙分支", "甲分支"])
    const before = listCompressedEdges(root)
    const merged = mergeCandidates(root, ["丙分支"])
    const after = listCompressedEdges(merged)

    expect(before.map(edge => edge.text)).toEqual(["乙分支", "甲分支"])
    expect(after.find(edge => edge.text === "乙分支")?.id).toBe(before[0].id)
  })
})
