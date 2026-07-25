import { describe, expect, it } from "vitest"
import { createSiteAdapters, resolveEditorAdapter } from "./site-adapters"
import type { EditorAdapter } from "./editor"

const target = {} as EventTarget
const base = (): EditorAdapter => ({
  id: "contenteditable",
  detect: value => value === target,
  readContext: () => undefined,
  getCaretRect: () => undefined,
  fingerprint: () => "anchor",
  insertText: () => ({ ok: true }),
  verifyInsertion: () => true,
  observe: () => () => undefined,
})

describe("site editor adapters", () => {
  it.each([
    ["https://docs.feishu.cn/docx/example", "feishu"],
    ["https://www.yuque.com/team/doc", "yuque"],
    ["https://alidocs.dingtalk.com/i/nodes/example", "dingtalk"],
  ])("selects the %s first-class adapter", (url, expected) => {
    expect(resolveEditorAdapter(target, createSiteAdapters(url, base))?.id).toBe(expected)
  })

  it("requires both a supported host and editable capability", () => {
    expect(
      resolveEditorAdapter({} as EventTarget, createSiteAdapters("https://docs.feishu.cn", base)),
    ).toBe(undefined)
    expect(resolveEditorAdapter(target, createSiteAdapters("https://example.com", base))).toBe(
      undefined,
    )
  })
})
