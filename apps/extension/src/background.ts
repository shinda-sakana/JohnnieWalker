import { createBackgroundCompletionHandler } from "./completion/message"
import {
  completionStreamPortName,
  createBackgroundStreamPortHandler,
} from "./completion/stream-port"

const complete = createBackgroundCompletionHandler()
const stream = createBackgroundStreamPortHandler()

chrome.runtime.onConnect.addListener(port => {
  if (port.name === completionStreamPortName) stream(port as unknown as Parameters<typeof stream>[0])
})

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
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
