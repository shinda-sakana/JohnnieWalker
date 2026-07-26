import { describe, expect, it } from "vitest"
import { mergeAsyncStreams } from "./concurrent-streams"

const deferred = () => {
  let resolve!: () => void
  return { promise: new Promise<void>(value => { resolve = value }), resolve }
}

describe("concurrent async stream merge", () => {
  it("does not serialize a faster branch behind a blocked branch", async () => {
    const releaseOne = deferred()
    async function* one() { yield "one-a"; await releaseOne.promise; yield "one-b" }
    async function* two() { yield "two-a"; yield "two-b" }
    const received: string[] = []
    for await (const event of mergeAsyncStreams([
      { id: "branch-1", stream: one() }, { id: "branch-2", stream: two() },
    ])) {
      if (event.type === "chunk") received.push(`${event.streamId}:${event.value}`)
      if (received.includes("branch-2:two-b")) releaseOne.resolve()
    }
    expect(received.indexOf("branch-2:two-b")).toBeLessThan(received.indexOf("branch-1:one-b"))
  })

  it("isolates iterator errors and continues the surviving stream", async () => {
    async function* broken() { yield "before"; throw new Error("broken") }
    async function* healthy() { yield "still"; yield "alive" }
    const events = []
    for await (const event of mergeAsyncStreams([
      { id: "broken", stream: broken() }, { id: "healthy", stream: healthy() },
    ])) events.push(event)
    expect(events).toContainEqual({ streamId: "broken", type: "error", value: "broken" })
    expect(events).toContainEqual({ streamId: "healthy", type: "chunk", value: "alive" })
    expect(events).toContainEqual({ streamId: "healthy", type: "done" })
  })
})
