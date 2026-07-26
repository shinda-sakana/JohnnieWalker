import { appendFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

export type CompletionDiagnosticEntry = {
  timestamp?: number
  category: string
  name: string
  data: unknown
  pageUrl?: string
  tabId?: number
  frameId?: number
}

export const completionDiagnosticLogPath = join(
  tmpdir(),
  "browser-distill-runtime",
  "completion-diagnostics.txt",
)

export function appendCompletionDiagnostics(
  entries: CompletionDiagnosticEntry[],
  options: { path?: string; maxBytes?: number } = {},
) {
  const path = options.path ?? completionDiagnosticLogPath
  const maxBytes = options.maxBytes ?? 10 * 1024 * 1024
  mkdirSync(dirname(path), { recursive: true })
  if (existsSync(path) && statSync(path).size >= maxBytes) {
    const rotated = `${path}.1.txt`
    if (existsSync(rotated)) unlinkSync(rotated)
    renameSync(path, rotated)
  }
  const lines = entries.map(entry => JSON.stringify({ timestamp: entry.timestamp ?? Date.now(), ...entry })).join("\n")
  if (lines) appendFileSync(path, `${lines}\n`, "utf8")
}
