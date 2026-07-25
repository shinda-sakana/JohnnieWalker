import { describe, expect, it } from "vitest"
import { derivePureInsertion } from "./input-delta"

describe("pure input delta", () => {
  it("derives typing, paste-style diffs, and emoji insertions", () => {
    expect(
      derivePureInsertion(
        { before: "项目", after: "后文" },
        { before: "项目验", after: "后文" },
        { inputType: "insertText", data: "验" },
        true,
      ),
    ).toBe("验")
    expect(
      derivePureInsertion(
        { before: "项目", after: "" },
        { before: "项目粘贴文本", after: "" },
        { inputType: "insertFromPaste", data: null },
        true,
      ),
    ).toBe("粘贴文本")
    expect(
      derivePureInsertion(
        { before: "继续", after: "" },
        { before: "继续😀", after: "" },
        { inputType: "insertText", data: "😀" },
        true,
      ),
    ).toBe("😀")
  })

  it("verifies event data against capped context suffixes", () => {
    const previous = "a".repeat(12_000)
    const next = `${previous}中`.slice(-12_000)
    expect(
      derivePureInsertion(
        { before: previous, after: "" },
        { before: next, after: "" },
        { inputType: "insertText", data: "中" },
        true,
      ),
    ).toBe("中")
  })

  it("rejects unchanged, composing, destructive, replacement, and ambiguous changes", () => {
    const previous = { before: "项目", after: "后文" }
    expect(derivePureInsertion(previous, previous, { inputType: "insertText", data: null }, true)).toBeUndefined()
    expect(
      derivePureInsertion(previous, { before: "项目验", after: "后文" }, { inputType: "insertText", data: "验", isComposing: true }, true),
    ).toBeUndefined()
    expect(
      derivePureInsertion(previous, { before: "项", after: "后文" }, { inputType: "deleteContentBackward", data: null }, true),
    ).toBeUndefined()
    expect(
      derivePureInsertion(previous, { before: "项目验", after: "后文" }, { inputType: "insertReplacementText", data: "验" }, true),
    ).toBeUndefined()
    expect(
      derivePureInsertion(previous, { before: "项目验", after: "变化" }, { inputType: "insertText", data: "验" }, true),
    ).toBeUndefined()
    expect(
      derivePureInsertion(previous, { before: "完全不同", after: "后文" }, { inputType: "insertText", data: "验" }, true),
    ).toBeUndefined()
    expect(
      derivePureInsertion(previous, { before: "项目验", after: "后文" }, { inputType: "insertText", data: "验" }, false),
    ).toBeUndefined()
  })
})
