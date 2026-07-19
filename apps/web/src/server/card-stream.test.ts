import { describe, expect, it, vi } from "vitest"
import { createCardEventHub } from "./card-events"
import { createCardSnapshotStream, type CardSnapshot } from "./card-stream"

const decoder = new TextDecoder()

function snapshot(revision: number, pending = 0): CardSnapshot {
  return {
    revision,
    queue: { total: pending, pending, processing: 0, retryWait: 0 },
    currentSkill: null,
    retryCount: 0,
  }
}

function harness(initial = snapshot(0)) {
  const hub = createCardEventHub()
  let current = initial
  const scheduled: Array<() => void> = []
  const cleared: unknown[] = []
  const stream = createCardSnapshotStream({
    getSnapshot: () => current,
    subscribe: hub.subscribe,
    signal: new AbortController().signal,
    schedule: callback => {
      scheduled.push(callback)
      return callback
    },
    clearSchedule: handle => cleared.push(handle),
  })
  return { hub, scheduled, cleared, stream, set: (value: CardSnapshot) => (current = value) }
}

describe("knowledge card snapshot stream", () => {
  it("sends the initial database snapshot and a published update", async () => {
    const test = harness(snapshot(0, 1))
    const reader = test.stream.getReader()
    expect(decoder.decode((await reader.read()).value)).toContain('"pending":1')
    test.set(snapshot(1, 2))
    test.hub.publish()
    expect(decoder.decode((await reader.read()).value)).toContain('"revision":1')
    await reader.cancel()
  })

  it("emits heartbeats and polls database state after a missed event", async () => {
    const test = harness()
    const reader = test.stream.getReader()
    await reader.read()
    test.scheduled[0]()
    expect(decoder.decode((await reader.read()).value)).toBe(": heartbeat\n\n")
    test.set(snapshot(4, 3))
    test.scheduled[1]()
    expect(decoder.decode((await reader.read()).value)).toContain('"revision":4')
    await reader.cancel()
  })

  it("cleans up its subscription and schedules when aborted", async () => {
    const controller = new AbortController()
    const unsubscribe = vi.fn()
    const scheduled: Array<() => void> = []
    const clearSchedule = vi.fn()
    const stream = createCardSnapshotStream({
      getSnapshot: () => snapshot(0),
      subscribe: () => unsubscribe,
      signal: controller.signal,
      schedule: callback => (scheduled.push(callback), callback),
      clearSchedule,
    })
    const reader = stream.getReader()
    await reader.read()
    controller.abort()
    expect((await reader.read()).done).toBe(true)
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(clearSchedule).toHaveBeenCalledTimes(2)
  })

  it("closes immediately when the request was already aborted", async () => {
    const controller = new AbortController()
    controller.abort()
    const unsubscribe = vi.fn()
    const schedule = vi.fn()
    const reader = createCardSnapshotStream({
      getSnapshot: () => snapshot(0),
      subscribe: () => unsubscribe,
      signal: controller.signal,
      schedule,
    }).getReader()
    expect((await reader.read()).done).toBe(true)
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(schedule).not.toHaveBeenCalled()
  })

  it("uses current database state for a reconnect snapshot", async () => {
    const test = harness(snapshot(9, 2))
    const reader = test.stream.getReader()
    const first = decoder.decode((await reader.read()).value)
    expect(first).toContain('"revision":9')
    expect(first).toContain('"pending":2')
    await reader.cancel()
  })
})
