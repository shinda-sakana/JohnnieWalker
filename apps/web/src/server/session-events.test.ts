import { describe, expect, it, vi } from "vitest"
import { createSessionEventHub } from "./session-events"

describe("session event hub", () => {
  it("publishes only to the requested session and supports unsubscribe", () => {
    const hub = createSessionEventHub()
    const first = vi.fn()
    const second = vi.fn()
    const unsubscribe = hub.subscribe("one", first)
    hub.subscribe("two", second)
    hub.publish("one")
    unsubscribe()
    hub.publish("one")
    expect(first).toHaveBeenCalledOnce()
    expect(second).not.toHaveBeenCalled()
  })

  it("isolates listeners that throw", () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const hub = createSessionEventHub()
    const healthy = vi.fn()
    hub.subscribe("one", () => {
      throw new Error("listener failed")
    })
    hub.subscribe("one", healthy)
    expect(() => hub.publish("one")).not.toThrow()
    expect(healthy).toHaveBeenCalledOnce()
    expect(report).toHaveBeenCalledOnce()
    report.mockRestore()
  })
})
