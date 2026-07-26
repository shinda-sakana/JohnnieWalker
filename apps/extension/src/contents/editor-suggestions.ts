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
import { captureDocumentFromDom, domPathForNode } from "../document-capture"
import { createLiveTreeClient } from "../live-tree/client"
import { createDomObserver } from "../live-tree/dom-observer"

export const config: PlasmoCSConfig = {
  matches: ["http://*/*", "https://*/*"],
  all_frames: true,
  run_at: "document_idle",
}

const debugging = isCompletionDebugPage(new URL(location.href), document)
const debug = debugging ? createDomDebugSink({ dispatchEvent: event => window.dispatchEvent(event), CustomEvent }) : undefined
const pathFor = (node: unknown) => domPathForNode(node as Node, document.body)
const adapters = [
  ...(debugging ? createPlaygroundSiteAdapters() : []),
  ...createSiteAdapters(location.href),
  createNativeControlAdapter({ domPathFor: pathFor }),
  ...(debugging ? [createPlaygroundGenericAdapter()] : [createContentEditableAdapter({ domPathFor: pathFor })]),
]

const treeClient = createLiveTreeClient({
  navigationKey: `${location.href}:${performance.timeOrigin}`,
  capture: async () => captureDocumentFromDom(document, 3),
  runtime: { sendMessage: message => chrome.runtime.sendMessage(message) },
  createObserver: initialState => createDomObserver({
    root: document.body,
    resolveNodeId(node) {
      const path = domPathForNode(node, document.body)
      if (!path) return undefined
      const current = treeClient.state() ?? initialState
      return Object.values(current.nodes).find(candidate =>
        candidate.domPath.length === path.length &&
        candidate.domPath.every((part, index) => part === path[index]))?.id
    },
  }),
})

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
void treeClient.start().then(() => controller.start(), error => {
  debug?.("error", "live-tree-start-failed", { message: error instanceof Error ? error.message : String(error) })
  controller.start()
})

window.addEventListener("pagehide", () => {
  controller.destroy()
  treeClient.destroy()
}, { once: true })
