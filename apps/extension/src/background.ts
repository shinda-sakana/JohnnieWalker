import { createBackgroundCompletionHandler } from "./completion/message"

const complete = createBackgroundCompletionHandler()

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
