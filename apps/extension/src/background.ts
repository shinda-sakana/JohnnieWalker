import { createBackgroundCompletionHandler } from "./completion/message"
import {
  completionStreamPortName,
  createBackgroundStreamPortHandler,
} from "./completion/stream-port"
import { createLiveTreeMessageHandler, isLiveTreeMessage } from "./live-tree/messages"
import { createTabTreeRegistry } from "./live-tree/tab-tree-host"

const complete = createBackgroundCompletionHandler()
const stream = createBackgroundStreamPortHandler()
const treeRegistry = createTabTreeRegistry({
  storage: {
    async get(key) {
      return (await chrome.storage.session.get(key))[key]
    },
    async set(key, value) {
      await chrome.storage.session.set({ [key]: value })
    },
    async remove(key) {
      await chrome.storage.session.remove(key)
    },
  },
})
const treeMessages = createLiveTreeMessageHandler(treeRegistry)

chrome.runtime.onConnect.addListener(port => {
  if (port.name === completionStreamPortName) stream(port as unknown as Parameters<typeof stream>[0])
})

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "completion-diagnostics") {
    const entries = Array.isArray(message.entries) ? message.entries.slice(0, 200) : []
    void fetch("http://127.0.0.1:3000/api/diagnostics/completion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pageUrl: typeof message.pageUrl === "string" ? message.pageUrl : sender.url,
        tabId: sender.tab?.id,
        frameId: sender.frameId,
        entries,
      }),
    }).then(
      response => sendResponse({ ok: response.ok }),
      () => sendResponse({ ok: false }),
    )
    return true
  }
  if (message?.type === "live-tree-export-active") {
    const tabId = Number(message.tabId)
    if (!Number.isInteger(tabId) || tabId < 0) return false
    void treeRegistry.export(tabId).then(
      value => sendResponse({ ok: true, value }),
      error => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    )
    return true
  }
  if (isLiveTreeMessage(message)) {
    const tabId = sender.tab?.id
    const frameId = sender.frameId ?? 0
    if (tabId === undefined) return false
    void treeMessages({ tabId, frameId, message }).then(
      value => sendResponse({ ok: true, value }),
      error => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }),
    )
    return true
  }
  if (
    message?.type !== "document-completion" &&
    message?.type !== "cancel-document-completion"
  )
    return false
  void complete(message).then(
    value => sendResponse({ ok: true, value }),
    error => sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) }),
  )
  return true
})

chrome.tabs.onRemoved.addListener(tabId => {
  void treeRegistry.release(tabId)
})
