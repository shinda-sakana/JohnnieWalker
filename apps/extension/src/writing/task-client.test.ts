import { describe, expect, it, vi } from "vitest"
import { createWritingTaskClient } from "./task-client"

describe("writing task client", () => {
  it("reconnects after the last persisted event sequence", () => {
    const sources: any[] = []
    const eventSourceFactory = vi.fn((url: string) => {
      const source: any = { url, onmessage: undefined, onerror: undefined, close: vi.fn() }
      sources.push(source)
      return source
    })
    const client = createWritingTaskClient({ fetch: vi.fn() as any, eventSourceFactory, setTimer: callback => callback() })
    const listener = vi.fn()
    const dispose = client.subscribe("task-1", listener)
    sources[0].onmessage({ data: JSON.stringify({ taskId: "task-1", sequence: 4, event: { type: "draft-append", text: "正文" } }) })
    sources[0].onerror()

    expect(listener).toHaveBeenCalledTimes(1)
    expect(eventSourceFactory).toHaveBeenLastCalledWith(expect.stringContaining("after=4"))
    dispose()
  })
})
