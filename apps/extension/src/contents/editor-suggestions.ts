import type { PlasmoCSConfig } from "plasmo"
import { api } from "../api"
import { createCompletionController } from "../completion/controller"
import {
  createContentEditableAdapter,
  createNativeControlAdapter,
} from "../completion/native-adapters"
import { createCompletionPopup } from "../completion/popup"
import { createPlaygroundGenericAdapter, createPlaygroundSiteAdapters, createSiteAdapters } from "../completion/site-adapters"
import { createDomDebugSink, isCompletionDebugPage } from "../completion/debug"
import { createPlaygroundCompletionStream, readPlaygroundProviderConfig } from "../completion/playground-provider"

export const config: PlasmoCSConfig = {
  matches: ["http://*/*", "https://*/*"],
  all_frames: true,
  run_at: "document_idle",
}

const debugging = isCompletionDebugPage(new URL(location.href), document)
const debug = debugging ? createDomDebugSink({ dispatchEvent: event => window.dispatchEvent(event), CustomEvent }) : undefined
const adapters = [
  ...(debugging ? createPlaygroundSiteAdapters() : []),
  ...createSiteAdapters(location.href),
  createNativeControlAdapter(),
  ...(debugging ? [createPlaygroundGenericAdapter()] : [createContentEditableAdapter()]),
]

let controller: ReturnType<typeof createCompletionController>
const popup = createCompletionPopup({
  onSelect: edgeId => controller.select(edgeId),
})
controller = createCompletionController({
  adapters,
  popup,
  stream: debugging && debug
    ? createPlaygroundCompletionStream(
        () => readPlaygroundProviderConfig(document),
        debug,
        api.streamCompletion,
      )
    : api.streamCompletion,
  debug,
})
controller.start()

window.addEventListener("pagehide", () => controller.destroy(), { once: true })
