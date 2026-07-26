import { describe, expect, it, vi } from "vitest"
import { encodeCompletionEvent, type CompletionStreamRequest } from "@browser-distill/shared"
import { createBackgroundStreamPortHandler, createCompletionStreamClient } from "./stream-port"

function portPair() {
  const make = () => {
    const message = new Set<(value: any) => void>()
    const disconnect = new Set<() => void>()
    return {
      peer: undefined as any,
      postMessage(value: any) { this.peer.onMessage.emit(value) },
      disconnect() { this.onDisconnect.emit(); this.peer.onDisconnect.emit() },
      onMessage: { addListener: (fn: any) => message.add(fn), removeListener: (fn: any) => message.delete(fn), emit: (value: any) => message.forEach(fn => fn(value)) },
      onDisconnect: { addListener: (fn: any) => disconnect.add(fn), removeListener: (fn: any) => disconnect.delete(fn), emit: () => disconnect.forEach(fn => fn()) },
    }
  }
  const client = make(); const background = make(); client.peer = background; background.peer = client
  return { client, background }
}

const input = {
  pageUrl: "https://example.com", pageTitle: "Doc", before: "", after: "", blocks: [], committedText: "",
  anchorFingerprint: "a", revision: 1, sessionId: "s", requestFamilyId: "f", pageContextVersion: 1, trieRevision: 1,
  fastContext: { pageTitle: "Doc", sectionPath: [], sectionSummary: "", caretBefore: "", caretAfter: "", recentEdits: [] },
} satisfies CompletionStreamRequest

describe("completion stream runtime port", () => {
  it("forwards decoded server events to the client", async () => {
    const { client, background } = portPair()
    const envelope = { sessionId: "s", requestFamilyId: "f", anchorFingerprint: "a", pageContextVersion: 1, trieRevision: 1, phase: "fast-seed" as const, event: { type: "phase-complete" as const, terminalCount: 1 } }
    const fetcher = vi.fn(async () => new Response(encodeCompletionEvent(envelope), { status: 200 }))
    createBackgroundStreamPortHandler(fetcher as typeof fetch)(background)
    const received: unknown[] = []

    await createCompletionStreamClient(() => client).start(input, { onEvent: event => received.push(event) })

    expect(received).toEqual([envelope])
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("/api/completions/stream"), expect.objectContaining({ method: "POST" }))
  })

  it("propagates AbortSignal cancellation to the background fetch", async () => {
    const { client, background } = portPair()
    let serverSignal: AbortSignal | undefined
    const fetcher = vi.fn(async (_url, init) => {
      serverSignal = init?.signal as AbortSignal
      await new Promise((_resolve, reject) => serverSignal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))))
      return new Response()
    })
    createBackgroundStreamPortHandler(fetcher as typeof fetch)(background)
    const abort = new AbortController()
    const running = createCompletionStreamClient(() => client).start(input, {}, abort.signal)
    await vi.waitFor(() => expect(serverSignal).toBeDefined())
    abort.abort()
    await expect(running).rejects.toMatchObject({ name: "AbortError" })
    expect(serverSignal?.aborted).toBe(true)
  })
})
