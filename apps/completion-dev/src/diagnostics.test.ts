import { describe, expect, it, vi } from "vitest"
import { createDiagnosticStore, filterEntries, sanitizeDebugData } from "./diagnostics"

describe("diagnostics", () => {
  it("retains newest entries", () => { const s=createDiagnosticStore(2); s.append("playground","dom","a",{}); s.append("extension","request","b",{}); s.append("extension","error","c",{}); expect(s.snapshot().map(x=>x.name)).toEqual(["b","c"]) })
  it("sanitizes long strings and secrets", () => expect(sanitizeDebugData({ text:"x".repeat(600), authorization:"secret" })).toEqual({ text:`${"x".repeat(500)}…`, authorization:"[redacted]" }))
  it("notifies and filters", () => { const s=createDiagnosticStore(); const fn=vi.fn(); s.subscribe(fn); s.append("extension","request","start",{mode:"deterministic"}); expect(fn).toHaveBeenCalled(); expect(filterEntries(s.snapshot(),{source:"extension",category:"request",search:"DETERMINISTIC"})).toHaveLength(1) })
})
