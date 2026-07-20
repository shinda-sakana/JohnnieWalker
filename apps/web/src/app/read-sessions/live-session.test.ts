import { describe, expect, it } from "vitest"
import { mergeLiveDetail, mergeSessionSnapshot, shouldFollowTimeline } from "./live-session"

describe("live session state", () => {
  it("updates the matching list item from a detail snapshot", () => {
    const detail = {
      session: { id: "one", status: "distilling", updatedAt: 2 },
      snapshot: { title: "Page" },
      messages: [{ id: 1 }],
      events: [],
    }
    expect(
      mergeSessionSnapshot(
        [
          { id: "one", status: "reading", updatedAt: 1 },
          { id: "two", status: "queued" },
        ],
        detail,
      ),
    ).toEqual([
      { id: "one", status: "distilling", updatedAt: 2, snapshot: { title: "Page" } },
      { id: "two", status: "queued" },
    ])
  })

  it("only follows new records when the reader is near the bottom", () => {
    expect(shouldFollowTimeline({ scrollTop: 700, clientHeight: 300, scrollHeight: 1_050 })).toBe(
      true,
    )
    expect(shouldFollowTimeline({ scrollTop: 200, clientHeight: 300, scrollHeight: 1_050 })).toBe(
      false,
    )
  })

  it("preserves the immutable snapshot node index across lightweight SSE updates", () => {
    expect(
      mergeLiveDetail(
        { session: { id: "one" }, snapshotNodes: [{ id: "root" }], events: [] },
        { session: { id: "one" }, events: [{ id: 1 }] },
      ),
    ).toEqual({
      session: { id: "one" },
      snapshotNodes: [{ id: "root" }],
      events: [{ id: 1 }],
    })
  })
})
