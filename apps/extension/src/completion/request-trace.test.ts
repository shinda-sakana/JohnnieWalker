import { describe, expect, it } from "vitest"
import { createRequestTraceId, sanitizeAnchor, summarizeCandidates } from "./request-trace"

describe("completion request trace", () => {
  it("creates stable request IDs", () => {
    expect(createRequestTraceId("session", 4, 2)).toBe("session:4:2")
  })

  it("identifies an anchor without exposing its text", () => {
    const result = sanitizeAnchor("1:13:13:secret body")
    expect(result.structuralPrefix).toBe("1:13:13")
    expect(result.digest).toMatch(/^[0-9a-f]{8}$/)
    expect(JSON.stringify(result)).not.toContain("secret body")
  })

  it("summarizes candidate lifecycle state", () => {
    expect(summarizeCandidates([
      { terminal: true, selectable: true },
      { terminal: false, selectable: false },
    ])).toEqual({ total: 2, terminal: 1, incomplete: 1, selectable: 1 })
  })
})
