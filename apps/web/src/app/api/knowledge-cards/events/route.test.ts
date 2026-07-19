import { describe, expect, it, vi } from "vitest"

const { activeRuntime } = vi.hoisted(() => ({
  activeRuntime: {
    getCardSnapshot: () => ({
      revision: 0,
      queue: { total: 0, pending: 0, processing: 0, retryWait: 0 },
      currentSkill: null,
      retryCount: 0,
    }),
    cardEvents: { subscribe: () => () => undefined },
  },
}))
vi.mock("@/server/runtime", () => ({ runtime: () => activeRuntime }))
vi.mock("@/server/card-stream", () => ({
  createCardSnapshotStream: () =>
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("event: snapshot\ndata: {}\n\n"))
      },
    }),
}))

import { GET } from "./route"

describe("knowledge card event route", () => {
  it("returns an unbuffered non-cacheable event stream", async () => {
    const response = GET(new Request("http://localhost/api/knowledge-cards/events"))
    expect(response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8")
    expect(response.headers.get("cache-control")).toBe("no-cache, no-transform")
    expect(response.headers.get("connection")).toBe("keep-alive")
    expect(response.headers.get("x-accel-buffering")).toBe("no")
    await response.body!.cancel()
  })
})
