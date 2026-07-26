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

type RootMatcher = (target: EventTarget | null, selectors: readonly string[]) => boolean
const matchesRoot: RootMatcher = (target, selectors) => {
  const element = target as Element | null
  return Boolean(element?.closest?.(selectors.join(",")))
}

export function createPlaygroundSiteAdapters(
  contentFactory: (options?: ContentEditableOptions) => EditorAdapter = createContentEditableAdapter,
  matcher: RootMatcher = matchesRoot,
) {
  const definitions = [
    ["feishu", siteRootSelectors.feishu.slice(0, 3)],
    ["yuque", siteRootSelectors.yuque.slice(0, 3)],
    ["dingtalk", siteRootSelectors.dingtalk.slice(0, 3)],
  ] as const
  return definitions.map(([id, rootSelectors]) => {
    const base = contentFactory({ rootSelectors: [...rootSelectors] })
    return {
      ...base,
      id: `playground-${id}`,
      detect: (target: EventTarget | null) => matcher(target, rootSelectors) && base.detect(target),
    }
  })
}

export function createPlaygroundGenericAdapter(
  contentFactory: (options?: ContentEditableOptions) => EditorAdapter = createContentEditableAdapter,
  matcher: RootMatcher = matchesRoot,
) {
  const rootSelectors = ["[data-generic-editor]"]
  const base = contentFactory({ rootSelectors })
  return {
    ...base,
    id: "playground-contenteditable",
    detect: (target: EventTarget | null) => matcher(target, rootSelectors) && base.detect(target),
  }
}

export function createSiteAdapters(
  pageUrl: string,
  contentFactory: (options?: ContentEditableOptions) => EditorAdapter = createContentEditableAdapter,
  contentOptions: ContentEditableOptions = {},
) {
  const hostname = new URL(pageUrl).hostname
  if (isFeishuHost(hostname))
    return [siteAdapter("feishu", contentFactory({ ...contentOptions, rootSelectors: [...siteRootSelectors.feishu] }))]
  if (isYuqueHost(hostname))
    return [siteAdapter("yuque", contentFactory({ ...contentOptions, rootSelectors: [...siteRootSelectors.yuque] }))]
  if (isDingTalkHost(hostname))
    return [siteAdapter("dingtalk", contentFactory({ ...contentOptions, rootSelectors: [...siteRootSelectors.dingtalk] }))]
  return []
}

export function resolveEditorAdapter(
  target: EventTarget | null,
  adapters: EditorAdapter[],
) {
  return adapters.find(adapter => adapter.detect(target))
}
