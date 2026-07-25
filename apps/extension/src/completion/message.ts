import type { CompletionRequest, CompletionResponse } from "@browser-distill/shared"

export type CompletionMessage =
  | {
      type: "document-completion"
      requestId: string
      input: CompletionRequest
    }
  | {
      type: "cancel-document-completion"
      requestId: string
    }

type SendMessage = (message: CompletionMessage) => Promise<unknown>
let nextRequestId = 1

export function createCompletionMessageClient(sendMessage: SendMessage) {
  return async (input: CompletionRequest, signal?: AbortSignal): Promise<CompletionResponse> => {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError")
    const requestId = `completion-${nextRequestId++}`
    const response = sendMessage({ type: "document-completion", requestId, input })
    if (!signal) return (await response) as CompletionResponse
    let rejectAbort: ((reason?: unknown) => void) | undefined
    const aborted = new Promise((_, reject) => {
      rejectAbort = reject
    })
    const cancel = () => {
      void sendMessage({ type: "cancel-document-completion", requestId }).catch(() => undefined)
      rejectAbort?.(new DOMException("Aborted", "AbortError"))
    }
    signal.addEventListener("abort", cancel, { once: true })
    try {
      return (await Promise.race([response, aborted])) as CompletionResponse
    } finally {
      signal.removeEventListener("abort", cancel)
    }
  }
}

export function createBackgroundCompletionHandler(
  fetchImpl: typeof fetch = fetch,
) {
  const requests = new Map<string, AbortController>()
  const canceled = new Set<string>()
  return async (message: unknown): Promise<CompletionResponse | undefined> => {
    const candidate = message as Partial<CompletionMessage> | null
    if (
      candidate?.type === "cancel-document-completion" &&
      typeof candidate.requestId === "string"
    ) {
      canceled.add(candidate.requestId)
      requests.get(candidate.requestId)?.abort()
      return
    }
    if (
      candidate?.type !== "document-completion" ||
      typeof candidate.requestId !== "string" ||
      !candidate.input
    )
      throw new Error("Unsupported extension message")
    const controller = new AbortController()
    requests.set(candidate.requestId, controller)
    if (canceled.delete(candidate.requestId)) controller.abort()
    try {
      const response = await fetchImpl("http://127.0.0.1:3000/api/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(candidate.input),
        signal: controller.signal,
      })
      const data = await response.json()
      if (!response.ok)
        throw new Error(
          typeof data === "object" && data && "error" in data
            ? String(data.error)
            : "Completion request failed",
        )
      return data as CompletionResponse
    } finally {
      requests.delete(candidate.requestId)
      canceled.delete(candidate.requestId)
    }
  }
}
