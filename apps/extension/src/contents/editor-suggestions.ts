import type { PlasmoCSConfig } from "plasmo"
import { api } from "../api"
import { createCompletionController } from "../completion/controller"
import {
  createContentEditableAdapter,
  createNativeControlAdapter,
} from "../completion/native-adapters"
import { createCompletionPopup } from "../completion/popup"
import { createPlaygroundGenericAdapter, createPlaygroundSiteAdapters, createSiteAdapters } from "../completion/site-adapters"
import { createConsoleDebugSink, createDomDebugSink, createRemoteDebugSink, isCompletionDebugPage } from "../completion/debug"
import type { CompletionDebugSink } from "../completion/debug"
import { createPlaygroundCompletionStream, readPlaygroundProviderConfig } from "../completion/playground-provider"
import { fromDisclosures } from "../completion/controller"
import { resolveEditorAdapter } from "../completion/site-adapters"
import { captureDocumentFromDom, captureDomNode, domPathForNode } from "../document-capture"
import { createLiveTreeClient } from "../live-tree/client"
import { createDomObserver } from "../live-tree/dom-observer"
import { createWritingAnchorRegistry } from "../writing/anchor-registry"
import { isWritingContentRequest } from "../writing/messages"
import { observeCompletionEnabled, readCompletionEnabled } from "../writing/settings"

export const config: PlasmoCSConfig = {
  matches: ["http://*/*", "https://*/*"],
  all_frames: true,
  run_at: "document_idle",
}

const debugging = isCompletionDebugPage(new URL(location.href), document)
const consoleDebug = createConsoleDebugSink(console)
const remoteDebug = createRemoteDebugSink({
  sendBatch: entries => chrome.runtime.sendMessage({
    type: "completion-diagnostics",
    pageUrl: location.href,
    entries,
  }),
})
const debug: CompletionDebugSink = debugging
  ? createDomDebugSink({ dispatchEvent: event => window.dispatchEvent(event), CustomEvent })
  : ((category, name, data) => {
      consoleDebug(category, name, data)
      remoteDebug(category, name, data)
    })
const pathFor = (node: unknown) => domPathForNode(node as Node, document.body)
const adapters = [
  ...(debugging ? createPlaygroundSiteAdapters() : []),
  ...createSiteAdapters(location.href, createContentEditableAdapter, { domPathFor: pathFor }),
  createNativeControlAdapter({ domPathFor: pathFor }),
  ...(debugging ? [createPlaygroundGenericAdapter()] : [createContentEditableAdapter({ domPathFor: pathFor })]),
]

const treeClient = createLiveTreeClient({
  navigationKey: `${location.href}:${performance.timeOrigin}`,
  capture: async () => captureDocumentFromDom(document, 3),
  diagnostic(name, data) {
    debug?.("structure", name, data)
  },
  waitForRender: () => new Promise(resolve => requestAnimationFrame(() => resolve())),
  onRefresh(event, data) {
    debug?.("request", `tree-refresh-${event}`, data)
  },
  runtime: { sendMessage: message => chrome.runtime.sendMessage(message) },
  async expandPath(targetPath, state) {
    const parent = Object.values(state.nodes)
      .filter(node => node.domPath.length < targetPath.length &&
        node.domPath.every((part, index) => part === targetPath[index]))
      .sort((left, right) => right.domPath.length - left.domPath.length)[0]
    if (!parent) return []
    let domParent: Node = document.body
    for (const index of parent.domPath) {
      const children = Array.from(domParent.childNodes).filter(child => Boolean(captureDomNode(child as any, undefined, 0)))
      const next = children[index]
      if (!next) return []
      domParent = next
    }
    const children = Array.from(domParent.childNodes).filter(child => Boolean(captureDomNode(child as any, undefined, 0)))
    if (!children.length) return []
    if (parent.childIds.length === 0)
      return children.flatMap((child, index) => {
        const node = captureDomNode(child as any, undefined, 3)
        return node ? [{ type: "insertNode" as const, parentId: parent.id, index, node }] : []
      })
    const missingIndex = targetPath[parent.domPath.length]
    const node = captureDomNode(children[missingIndex] as any, undefined, 3)
    return node ? [{ type: "insertNode", parentId: parent.id, index: missingIndex, node }] : []
  },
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

let controller: ReturnType<typeof createCompletionController> | undefined
const startController = () => {
  if (controller) return
  let next: ReturnType<typeof createCompletionController>
  const popup = createCompletionPopup({ onSelect: edgeId => next.select(edgeId) })
  next = createCompletionController({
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
    liveTree: treeClient,
  })
  controller = next
  next.start()
}
const stopController = () => {
  controller?.destroy()
  controller = undefined
}

void treeClient.start().catch(error => {
  debug?.("error", "live-tree-start-failed", { message: error instanceof Error ? error.message : String(error) })
})
void readCompletionEnabled().then(enabled => { if (enabled) startController() })
const stopCompletionSetting = observeCompletionEnabled(enabled => {
  if (enabled) startController()
  else stopController()
})

const writingAnchors = createWritingAnchorRegistry({ document })
let contextGeneration = 0
let latestContext: Promise<import("@browser-distill/shared").CompletionDocumentContext> | undefined

const captureWritingBookmark = () => {
  const selection = document.getSelection()
  if (!selection?.isCollapsed || !(selection.anchorNode instanceof Text)) return
  const adapter = resolveEditorAdapter(document.activeElement, adapters)
  const root = adapter?.binding?.()
  if (!adapter || !(root instanceof HTMLElement)) return
  const node = selection.anchorNode
  const offset = selection.anchorOffset
  if (!writingAnchors.observe({ node, root, offset })) return
  const editorContext = adapter.readContext()
  const caretLocation = adapter.locateCaretNode?.()
  if (!editorContext || !caretLocation) return
  const generation = ++contextGeneration
  const frozenAdapter = {
    ...adapter,
    readContext: () => editorContext,
    locateCaretNode: () => caretLocation,
  }
  latestContext = (async () => {
    const locator = await treeClient.locateCaret(frozenAdapter)
    if (!locator) throw new Error("Unable to map the remembered caret into the document tree")
    const [initialDisclosure, treeCaretDisclosure] = await Promise.all([
      treeClient.getInitialDisclosure(),
      treeClient.getCaretDisclosure(locator),
    ])
    if (generation !== contextGeneration) throw new Error("A newer writing caret replaced this context")
    return fromDisclosures(initialDisclosure, {
      ...treeCaretDisclosure,
      caret: { before: editorContext.before, after: editorContext.after },
    })
  })()
  latestContext.catch(error => {
    debug?.("error", "writing-context-failed", { message: error instanceof Error ? error.message : String(error) })
  })
}

document.addEventListener("selectionchange", captureWritingBookmark)
document.addEventListener("focusin", captureWritingBookmark)
captureWritingBookmark()

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isWritingContentRequest(message)) return false
  void (async () => {
    if (message.type === "writing-check-anchor") return writingAnchors.validate(message.anchorId)
    if (message.type === "writing-insert") return writingAnchors.insert(message.anchorId, message.text)
    const frozen = writingAnchors.freeze()
    if (!frozen.ok) return frozen
    if (!latestContext) return { ok: false, reason: "document-context-unavailable" }
    try {
      return { ok: true, anchor: frozen.anchor, documentContext: await latestContext }
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : String(error) }
    }
  })().then(sendResponse, error => sendResponse({ ok: false, reason: error instanceof Error ? error.message : String(error) }))
  return true
})

window.addEventListener("pagehide", () => {
  stopCompletionSetting()
  stopController()
  document.removeEventListener("selectionchange", captureWritingBookmark)
  document.removeEventListener("focusin", captureWritingBookmark)
  treeClient.destroy()
}, { once: true })
