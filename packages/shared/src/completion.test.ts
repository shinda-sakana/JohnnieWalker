import { describe, expect, it } from "vitest"
import {
  completionCandidatesSchema,
  completionRequestSchema,
  completionResponseSchema,
} from "./completion"

const candidate = (suffix: string) =>
  `这是一个用于验证文档补全协议边界的候选文本，它包含足够多的中文字符，并会构造成可供用户逐段选择的字典树分支。${suffix}`

describe("completion contracts", () => {
  it("accepts bounded caret context and five valid candidates", () => {
    expect(
      completionRequestSchema.parse({
        pageUrl: "https://example.com/doc",
        pageTitle: "Example",
        before: "前文",
        after: "后文",
        blocks: ["当前段落"],
        committedText: "",
        anchorFingerprint: "editor:1:20",
        revision: 1,
      }).revision,
    ).toBe(1)
    expect(
      completionCandidatesSchema.parse({
        candidates: ["甲", "乙", "丙", "丁", "戊"].map(candidate),
      }),
    ).toBeTruthy()
  })

  it("rejects candidate counts and Unicode lengths outside the contract", () => {
    expect(completionCandidatesSchema.safeParse({ candidates: [candidate("甲")] }).success).toBe(
      false,
    )
    expect(
      completionCandidatesSchema.safeParse({ candidates: Array(5).fill("太短") }).success,
    ).toBe(false)
    expect(
      completionCandidatesSchema.safeParse({ candidates: Array(5).fill("😀".repeat(101)) })
        .success,
    ).toBe(false)
  })

  it("requires normalized unique candidates in the public response", () => {
    expect(
      completionResponseSchema.safeParse({
        candidates: Array(5).fill(candidate("甲")),
        knowledgeUsed: true,
        sources: [],
        anchorFingerprint: "anchor",
        revision: 1,
      }).success,
    ).toBe(false)
  })
})
