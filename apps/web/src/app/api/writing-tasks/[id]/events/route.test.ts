import { describe, expect, it, vi } from "vitest"
const subscribe = vi.fn((_id, _after, listener) => {
  listener({ taskId: "task-1", sequence: 2, event: { type: "draft-append", text: "正文" }, createdAt: 123 })
  return () => undefined
})
vi.mock("@/server/runtime", () => ({ runtime: () => ({ writingTasks: { events: { subscribe } } }) }))
import { GET } from "./route"

describe("writing task event route", () => {
  it("streams replayed events after the requested sequence", async () => {
    const controller = new AbortController()
    const response = await GET(new Request("http://local/api/writing-tasks/task-1/events?after=1", { signal: controller.signal }), { params: Promise.resolve({ id: "task-1" }) })
    const reader = response.body!.getReader()
    const first = await reader.read()
    controller.abort()
    await reader.cancel()
    expect(response.headers.get("content-type")).toContain("text/event-stream")
    expect(new TextDecoder().decode(first.value)).toContain("id: 2")
    expect(subscribe).toHaveBeenCalledWith("task-1", 1, expect.any(Function))
  })
})
