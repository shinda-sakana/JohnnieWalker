import { describe, expect, it, vi } from "vitest"
import { createSessionSnapshotStream } from "./session-stream"

const decoder = new TextDecoder()

describe("distill session snapshot stream", () => {
  it("sends an initial snapshot and a notified update", async () => {
    let notify: () => void = () => undefined
    let detail: any = { session: { status: "reading", updatedAt: 1 }, messages: [], events: [] }
    const stream = createSessionSnapshotStream({
      getDetail: () => detail,
      subscribe: listener => {
        notify = listener
        return vi.fn()
      },
      signal: new AbortController().signal,
      heartbeatMs: 60_000,
      pollMs: 60_000,
    })
    const reader = stream.getReader()
    expect(decoder.decode((await reader.read()).value)).toContain("event: snapshot")
    detail = { session: { status: "distilling", updatedAt: 2 }, messages: [], events: [] }
    notify()
    expect(decoder.decode((await reader.read()).value)).toContain('"distilling"')
    await reader.cancel()
  })

  it("emits completion and closes for a terminal session", async () => {
    const unsubscribe = vi.fn()
    const stream = createSessionSnapshotStream({
      getDetail: () => ({
        session: { status: "succeeded", updatedAt: 2 },
        messages: [],
        events: [],
      }),
      subscribe: () => unsubscribe,
      signal: new AbortController().signal,
      heartbeatMs: 60_000,
      pollMs: 60_000,
    })
    const reader = stream.getReader()
    const first = decoder.decode((await reader.read()).value)
    expect(first).toContain("event: snapshot")
    expect(first).toContain("event: complete")
    expect((await reader.read()).done).toBe(true)
    expect(unsubscribe).toHaveBeenCalledOnce()
  })
})
