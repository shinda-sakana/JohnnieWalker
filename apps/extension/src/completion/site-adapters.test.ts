import { describe, expect, it } from "vitest"
import {
  createSiteAdapters,
  createPlaygroundSiteAdapters,
  createPlaygroundGenericAdapter,
  resolveEditorAdapter,
  siteRootSelectors,
} from "./site-adapters"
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

  it("configures editor-root discovery signals for each supported site", () => {
    const seen: string[][] = []
    const factory = (options?: { rootSelectors?: string[] }) => {
      seen.push(options?.rootSelectors ?? [])
      return base()
    }
    createSiteAdapters("https://docs.feishu.cn", factory)
    createSiteAdapters("https://www.yuque.com", factory)
    createSiteAdapters("https://alidocs.dingtalk.com", factory)

    expect(seen).toEqual([
      siteRootSelectors.feishu,
      siteRootSelectors.yuque,
      siteRootSelectors.dingtalk,
    ])
    expect(seen.every(selectors => selectors.length >= 3)).toBe(true)
  })

  it("forwards caret DOM path resolution to first-class site adapters", () => {
    const domPathFor = () => [2, 669, 1]
    let received: Parameters<typeof createSiteAdapters>[2]
    const factory = (options?: Parameters<typeof createSiteAdapters>[2]) => {
      received = options
      return base()
    }

    createSiteAdapters("https://docs.feishu.cn/docx/example", factory, { domPathFor })

    expect(received?.domPathFor).toBe(domPathFor)
    expect(received?.rootSelectors).toEqual(siteRootSelectors.feishu)
  })

  it("uses strict vendor selectors in the localhost playground", () => {
    const adapters = createPlaygroundSiteAdapters(base, (_target, selectors) =>
      selectors.some(selector => selector.includes("lake-engine")),
    )
    expect(resolveEditorAdapter(target, adapters)?.id).toBe("playground-yuque")
  })

  it("does not let the playground generic adapter claim vendor roots", () => {
    const adapter = createPlaygroundGenericAdapter(base, () => false)
    expect(adapter.detect(target)).toBe(false)
  })
})
