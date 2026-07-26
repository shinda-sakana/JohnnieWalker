import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { appendCompletionDiagnostics } from "./completion-diagnostic-log"

describe("completion diagnostic log", () => {
  it("appends one JSON event per line", () => {
    const directory = mkdtempSync(join(tmpdir(), "completion-diagnostics-"))
    const path = join(directory, "events.txt")
    appendCompletionDiagnostics([{ category: "request", name: "created", data: { requestId: "r1" } }], { path })
    const rows = readFileSync(path, "utf8").trim().split("\n").map(line => JSON.parse(line))
    expect(rows).toEqual([expect.objectContaining({ category: "request", name: "created", data: { requestId: "r1" } })])
    expect(rows[0].timestamp).toEqual(expect.any(Number))
  })

  it("rotates an oversized file before appending", () => {
    const directory = mkdtempSync(join(tmpdir(), "completion-diagnostics-"))
    const path = join(directory, "events.txt")
    writeFileSync(path, "old-data")
    appendCompletionDiagnostics([{ category: "error", name: "next", data: {} }], { path, maxBytes: 1 })
    expect(readFileSync(`${path}.1.txt`, "utf8")).toBe("old-data")
    expect(readFileSync(path, "utf8")).toContain('"name":"next"')
  })
})
