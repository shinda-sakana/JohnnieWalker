import { describe, expect, it, vi } from "vitest"
import type { CompletionRequest, CompletionResponse } from "@browser-distill/shared"
import {
  createBackgroundCompletionHandler,
  createCompletionMessageClient,
} from "./message"

const input = {
  pageUrl: "https://example.com/doc",
  pageTitle: "Example",
  before: "before",
  after: "",
  blocks: [],
  committedText: "",
  anchorFingerprint: "anchor",
  revision: 1,
} satisfies CompletionRequest

const output = {
  candidates: [],
  knowledgeUsed: false,
  sources: [],
  anchorFingerprint: "anchor",
  revision: 1,
} satisfies CompletionResponse

describe("background completion proxy", () => {
  it("keeps localhost fetches in the extension background context", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify(output), { status: 200 }))
    const handler = createBackgroundCompletionHandler(fetch)
    const client = createCompletionMessageClient(message => handler(message))

    await expect(client(input)).resolves.toEqual(output)
    expect(fetch).toHaveBeenCalledWith(
      "http://127.0.0.1:3000/api/completions",
      expect.objectContaining({ method: "POST", body: JSON.stringify(input) }),
    )
  })

  it("never forwards arbitrary message types to localhost", async () => {
    const fetch = vi.fn()
    const handler = createBackgroundCompletionHandler(fetch)

    await expect(handler({ type: "other", input })).rejects.toThrow("Unsupported")
    expect(fetch).not.toHaveBeenCalled()
  })

  it("propagates cancellation to the background fetch", async () => {
    let backgroundSignal: AbortSignal | undefined
    const fetch = vi.fn((_url: string | URL | Request, init?: RequestInit) => {
      backgroundSignal = init?.signal as AbortSignal
      return new Promise<Response>(() => undefined)
    })
    const handler = createBackgroundCompletionHandler(fetch)
    const client = createCompletionMessageClient(message => handler(message))
    const abort = new AbortController()

    const pending = client(input, abort.signal)
    abort.abort()

    await expect(pending).rejects.toMatchObject({ name: "AbortError" })
    await vi.waitFor(() => expect(backgroundSignal?.aborted).toBe(true))
  })

  it("uses globally unique request ids across independent clients", async () => {
    const ids: string[] = []
    const send = async (message: { requestId: string }) => {
      ids.push(message.requestId)
      return output
    }
    await Promise.all([
      createCompletionMessageClient(send)(input),
      createCompletionMessageClient(send)(input),
    ])

    expect(new Set(ids).size).toBe(2)
    expect(ids.every(id => /^[0-9a-f-]{36}$/i.test(id))).toBe(true)
  })
})
