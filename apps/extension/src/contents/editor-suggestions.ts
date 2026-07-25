import type { PlasmoCSConfig } from "plasmo"
import { api } from "../api"
import { createCompletionController } from "../completion/controller"
import {
  createContentEditableAdapter,
  createNativeControlAdapter,
} from "../completion/native-adapters"
import { createCompletionPopup } from "../completion/popup"
import { createSiteAdapters, siteRootSelectors } from "../completion/site-adapters"
import { createDomDebugSink, isCompletionDebugPage } from "../completion/debug"
import { createPlaygroundCompletionProvider, readPlaygroundProviderConfig } from "../completion/playground-provider"

export const config: PlasmoCSConfig = {
  matches: ["http://*/*", "https://*/*"],
  all_frames: true,
  run_at: "document_idle",
}

const debugging = isCompletionDebugPage(new URL(location.href), document)
const debug = debugging ? createDomDebugSink({ dispatchEvent: event => window.dispatchEvent(event), CustomEvent }) : undefined
const playgroundAdapter = (id: string, rootSelectors: readonly string[]) => ({
  ...createContentEditableAdapter({ rootSelectors: [...rootSelectors] }), id: `playground-${id}`,
})
const adapters = [
  ...(debugging ? [playgroundAdapter("feishu", siteRootSelectors.feishu.slice(0, 3)), playgroundAdapter("yuque", siteRootSelectors.yuque.slice(0, 3)), playgroundAdapter("dingtalk", siteRootSelectors.dingtalk.slice(0, 3))] : []),
  ...createSiteAdapters(location.href),
  createNativeControlAdapter(),
  createContentEditableAdapter(),
]

let controller: ReturnType<typeof createCompletionController>
const popup = createCompletionPopup({
  onSelect: edgeId => controller.select(edgeId),
})
controller = createCompletionController({
  adapters,
  popup,
  complete: debugging && debug
    ? createPlaygroundCompletionProvider(() => readPlaygroundProviderConfig(document), debug, api.complete)
    : api.complete,
  debug,
})
controller.start()

window.addEventListener("pagehide", () => controller.destroy(), { once: true })
