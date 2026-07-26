import {
  completionStreamEnvelopeSchema,
  createNdjsonDecoder,
  type CompletionStreamEnvelope,
  type CompletionStreamRequest,
} from "@browser-distill/shared"

type RuntimeEvent = {
  addListener(listener: (...args: any[]) => void): unknown
  removeListener?(listener: (...args: any[]) => void): unknown
}

export type CompletionRuntimePort = {
  postMessage(message: unknown): void
  disconnect(): void
  onMessage: RuntimeEvent
  onDisconnect: RuntimeEvent
}

export const completionStreamPortName = "browser-distill:completion-stream"

export function createCompletionStreamClient(
  connect: (name: string) => CompletionRuntimePort,
) {
  return {
    start(
      input: CompletionStreamRequest,
      handlers: {
        onEvent?(event: CompletionStreamEnvelope): void
        onError?(message: string): void
      },
      signal?: AbortSignal,
    ) {
      if (signal?.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"))
      const port = connect(completionStreamPortName)
      const requestId = crypto.randomUUID()
      return new Promise<void>((resolve, reject) => {
        let settled = false
        const cleanup = () => {
          port.onMessage.removeListener?.(onMessage)
          signal?.removeEventListener("abort", onAbort)
        }
        const finish = (action: () => void) => {
          if (settled) return
          settled = true
          cleanup()
          action()
        }
        const onMessage = (message: any) => {
          if (message?.requestId !== requestId) return
          if (message.type === "event") {
            handlers.onEvent?.(completionStreamEnvelopeSchema.parse(message.envelope))
            return
          }
          if (message.type === "error") {
            handlers.onError?.(String(message.message))
            finish(() => reject(new Error(String(message.message))))
            return
          }
          if (message.type === "complete") finish(resolve)
        }
        const onAbort = () => {
          port.postMessage({ type: "cancel", requestId })
          finish(() => reject(new DOMException("Aborted", "AbortError")))
        }
        port.onMessage.addListener(onMessage)
        signal?.addEventListener("abort", onAbort, { once: true })
        port.postMessage({ type: "start", requestId, input })
      })
    },
  }
}

export function createBackgroundStreamPortHandler(fetchImpl: typeof fetch = fetch) {
  return (port: CompletionRuntimePort) => {
    const requests = new Map<string, AbortController>()
    const onMessage = (message: any) => {
      if (message?.type === "cancel" && typeof message.requestId === "string") {
        requests.get(message.requestId)?.abort()
        return
      }
      if (message?.type !== "start" || typeof message.requestId !== "string") return
      const requestId = message.requestId
      const controller = new AbortController()
      requests.set(requestId, controller)
      void (async () => {
        try {
          const response = await fetchImpl("http://127.0.0.1:3000/api/completions/stream", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(message.input),
            signal: controller.signal,
          })
          if (!response.ok) {
            const data = await response.json().catch(() => undefined) as any
            throw new Error(data?.error ?? `Completion stream failed with ${response.status}`)
          }
          if (!response.body) throw new Error("Completion stream response has no body")
          const decoder = createNdjsonDecoder(envelope =>
            port.postMessage({ type: "event", requestId, envelope }),
          )
          const reader = response.body.getReader()
          while (true) {
            const result = await reader.read()
            if (result.done) break
            decoder.push(result.value)
          }
          decoder.finish()
          port.postMessage({ type: "complete", requestId })
        } catch (error) {
          if (!controller.signal.aborted)
            port.postMessage({
              type: "error",
              requestId,
              message: error instanceof Error ? error.message : String(error),
            })
        } finally {
          requests.delete(requestId)
        }
      })()
    }
    port.onMessage.addListener(onMessage)
    port.onDisconnect.addListener(() => {
      requests.forEach(request => request.abort())
      requests.clear()
    })
  }
}
