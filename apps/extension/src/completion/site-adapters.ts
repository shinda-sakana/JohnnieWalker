import type { EditorAdapter } from "./editor"
import { createContentEditableAdapter } from "./native-adapters"

const hostMatches = (hostname: string, domain: string) =>
  hostname === domain || hostname.endsWith(`.${domain}`)

export const isFeishuHost = (hostname: string) =>
  hostMatches(hostname, "feishu.cn") || hostMatches(hostname, "larksuite.com")
export const isYuqueHost = (hostname: string) => hostMatches(hostname, "yuque.com")
export const isDingTalkHost = (hostname: string) => hostMatches(hostname, "dingtalk.com")

function siteAdapter(id: string, base: EditorAdapter): EditorAdapter {
  return {
    ...base,
    id,
    detect: target => base.detect(target),
  }
}

export function createSiteAdapters(
  pageUrl: string,
  contentFactory: () => EditorAdapter = createContentEditableAdapter,
) {
  const hostname = new URL(pageUrl).hostname
  if (isFeishuHost(hostname)) return [siteAdapter("feishu", contentFactory())]
  if (isYuqueHost(hostname)) return [siteAdapter("yuque", contentFactory())]
  if (isDingTalkHost(hostname)) return [siteAdapter("dingtalk", contentFactory())]
  return []
}

export function resolveEditorAdapter(
  target: EventTarget | null,
  adapters: EditorAdapter[],
) {
  return adapters.find(adapter => adapter.detect(target))
}
