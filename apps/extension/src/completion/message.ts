import type { CompletionRequest, CompletionResponse } from "@browser-distill/shared"

export type CompletionMessage = {
  type: "document-completion"
  input: CompletionRequest
}

type SendMessage = (message: CompletionMessage) => Promise<unknown>

export function createCompletionMessageClient(sendMessage: SendMessage) {
  return async (input: CompletionRequest, signal?: AbortSignal): Promise<CompletionResponse> => {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError")
    const response = sendMessage({ type: "document-completion", input })
    if (!signal) return (await response) as CompletionResponse
    return (await Promise.race([
      response,
      new Promise((_, reject) =>
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        ),
      ),
    ])) as CompletionResponse
  }
}

export function createBackgroundCompletionHandler(
  fetchImpl: typeof fetch = fetch,
) {
  return async (message: unknown): Promise<CompletionResponse> => {
    const candidate = message as Partial<CompletionMessage> | null
    if (candidate?.type !== "document-completion" || !candidate.input)
      throw new Error("Unsupported extension message")
    const response = await fetchImpl("http://127.0.0.1:3000/api/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(candidate.input),
    })
    const data = await response.json()
    if (!response.ok)
      throw new Error(
        typeof data === "object" && data && "error" in data
          ? String(data.error)
          : "Completion request failed",
      )
    return data as CompletionResponse
  }
}
