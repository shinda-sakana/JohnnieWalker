import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { createCompletionDiagnosticSink } from "./completion-diagnostics"

describe("server completion diagnostics", () => {
  it("writes correlation and metadata while redacting content-bearing fields", () => {
    const path = join(mkdtempSync(join(tmpdir(), "completion-trace-")), "trace.txt")
    const sink = createCompletionDiagnosticSink({ path })
    sink(
      { diagnosticRequestId: "trace", sessionId: "session", requestFamilyId: "family" },
      "knowledge-scan-complete",
      { termCount: 2, matchedSkills: [{ skillId: "skill", versionId: "version" }], prompt: "private prompt", candidateText: "private output" },
    )
    const row = JSON.parse(readFileSync(path, "utf8").trim())
    expect(row).toMatchObject({ category: "server", name: "knowledge-scan-complete", data: { diagnosticRequestId: "trace", termCount: 2 } })
    expect(JSON.stringify(row)).not.toContain("private prompt")
    expect(JSON.stringify(row)).not.toContain("private output")
  })

  it("swallows persistence failures", () => {
    const sink = createCompletionDiagnosticSink({ path: "\0invalid" })
    expect(() => sink({ diagnosticRequestId: "trace", sessionId: "session", requestFamilyId: "family" }, "event", {})).not.toThrow()
  })
})
