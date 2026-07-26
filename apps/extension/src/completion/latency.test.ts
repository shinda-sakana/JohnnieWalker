import { describe, expect, it } from "vitest"
import { summarizeLatency } from "./latency"

describe("completion latency summary", () => {
  it("uses nearest-rank percentiles and counts the two-second misses", () => {
    const samples = Array.from({ length: 100 }, (_, index) => (index + 1) * 25)

    expect(summarizeLatency(samples)).toEqual({
      count: 100,
      p50: 1250,
      p95: 2375,
      misses: 20,
    })
  })

  it("returns zeroes for an empty run", () => {
    expect(summarizeLatency([])).toEqual({ count: 0, p50: 0, p95: 0, misses: 0 })
  })
})
