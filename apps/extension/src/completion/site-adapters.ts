import type { EditorAdapter } from "./editor"
import {
  createContentEditableAdapter,
  type ContentEditableOptions,
} from "./native-adapters"

const hostMatches = (hostname: string, domain: string) =>
  hostname === domain || hostname.endsWith(`.${domain}`)

export const isFeishuHost = (hostname: string) =>
  hostMatches(hostname, "feishu.cn") || hostMatches(hostname, "larksuite.com")
export const isYuqueHost = (hostname: string) => hostMatches(hostname, "yuque.com")
export const isDingTalkHost = (hostname: string) => hostMatches(hostname, "dingtalk.com")

export const siteRootSelectors = {
  feishu: [
    ".docx-editor",
    ".ace-editor",
    '[data-editor-container="true"]',
    '[role="textbox"][contenteditable="true"]',
  ],
  yuque: [
    ".lake-engine",
    '[data-testid="editor"]',
    ".ne-editor-body",
    '[role="textbox"][contenteditable="true"]',
  ],
  dingtalk: [
    ".suite-editor",
    ".ql-editor",
    "[data-editor-root]",
    '[role="textbox"][contenteditable="true"]',
  ],
} as const

function siteAdapter(id: string, base: EditorAdapter): EditorAdapter {
  return {
    ...base,
    id,
    detect: target => base.detect(target),
  }
}

export function createSiteAdapters(
  pageUrl: string,
  contentFactory: (options?: ContentEditableOptions) => EditorAdapter = createContentEditableAdapter,
) {
  const hostname = new URL(pageUrl).hostname
  if (isFeishuHost(hostname))
    return [siteAdapter("feishu", contentFactory({ rootSelectors: [...siteRootSelectors.feishu] }))]
  if (isYuqueHost(hostname))
    return [siteAdapter("yuque", contentFactory({ rootSelectors: [...siteRootSelectors.yuque] }))]
  if (isDingTalkHost(hostname))
    return [siteAdapter("dingtalk", contentFactory({ rootSelectors: [...siteRootSelectors.dingtalk] }))]
  return []
}

export function resolveEditorAdapter(
  target: EventTarget | null,
  adapters: EditorAdapter[],
) {
  return adapters.find(adapter => adapter.detect(target))
}
