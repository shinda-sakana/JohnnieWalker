import { describe, expect, it } from "vitest"
import type { CompleteCandidate } from "./trie"
import { copyForStage, layoutPopup, loadingPopupText, toPopupRows } from "./popup"
import { createStreamingTrieAssembler } from "./streaming-trie"

const candidates = ["最长候选文本", "第二候选", "第三", "第四"].map(
  (text, index) =>
    ({
      id: `edge-${index}`,
      text,
      bestRank: index,
      endpoint: {} as never,
    }) satisfies CompleteCandidate,
)

describe("completion popup", () => {
  it("uses stage-specific preparation copy", () => {
    expect(copyForStage("document-structure")).toBe("正在分析文档结构")
    expect(copyForStage("knowledge-match")).toBe("正在匹配相关知识")
    expect(copyForStage("completion-generation")).toBe("正在为你生成推荐输入")
  })
  it("uses the approved loading copy", () => {
    expect(loadingPopupText).toBe("正在为你生成推荐输入")
  })
  it("keeps every complete recommendation and shortcuts only the first three", () => {
    const rows = toPopupRows(candidates, "edge-3")

    expect(rows.map(row => row.shortcut)).toEqual(["1", "2", "3", undefined])
    expect(rows.map(row => row.text)).toEqual(candidates.map(candidate => candidate.text))
    expect(rows).toHaveLength(4)
    expect(rows[3]).toMatchObject({ active: true, position: 4, size: 4 })
  })

  it("shows generating candidates without enabling their shortcuts", () => {
    const rows = toPopupRows(
      [
        { ...candidates[0], selectable: false, generating: true },
        { ...candidates[1], selectable: true, generating: false },
        { ...candidates[2], selectable: true, generating: false },
        { ...candidates[3], selectable: true, generating: false },
        { ...candidates[0], id: "edge-4", selectable: true, generating: false },
      ],
      "edge-0",
    )

    expect(rows[0]).toMatchObject({
      selectable: false,
      generating: true,
      muted: true,
      shortcut: undefined,
    })
    expect(rows.slice(1).map(row => row.shortcut)).toEqual(["1", "2", "3", undefined])
    expect(rows[1]).toMatchObject({ selectable: true, generating: false, muted: false })
  })

  it("keeps numeric shortcuts attached to terminal candidates in source order", () => {
    const assembler = createStreamingTrieAssembler()
    for (const [index, [id, text]] of [
      ["seed", "long seed text"],
      ["branch-1", "x"],
      ["branch-2", "medium"],
    ].entries()) {
      assembler.apply({ type: "candidate-start", candidateId: id, baseRevision: 1 }, 1)
      assembler.apply({ type: "append", candidateId: id, sequence: 1, text }, 1)
      assembler.apply({ type: "terminal", candidateId: id, sequence: 2 }, 1)
      expect(index).toBeLessThan(3)
    }

    const rows = toPopupRows(
      assembler.list().map(candidate => ({
        ...candidate,
        bestRank: candidate.sourceRank,
        endpoint: {} as never,
      })),
      "seed",
    )
    expect(rows.map(row => [row.id, row.shortcut])).toEqual([
      ["seed", "1"],
      ["branch-1", "2"],
      ["branch-2", "3"],
    ])
  })

  it("prefers above the caret and clamps to the viewport", () => {
    expect(
      layoutPopup(
        { left: 280, top: 180, right: 282, bottom: 200 },
        { width: 300, height: 240 },
        { width: 160, height: 100 },
      ),
    ).toEqual({ left: 132, top: 72, side: "above" })
  })

  it("flips below when there is insufficient space above", () => {
    expect(
      layoutPopup(
        { left: 10, top: 20, right: 12, bottom: 40 },
        { width: 300, height: 240 },
        { width: 160, height: 100 },
      ).side,
    ).toBe("below")
  })
})
