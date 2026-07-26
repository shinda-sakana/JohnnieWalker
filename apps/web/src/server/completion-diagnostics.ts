import { appendCompletionDiagnostics } from "./completion-diagnostic-log"

export type CompletionDiagnosticScope = {
  diagnosticRequestId: string
  sessionId: string
  requestFamilyId: string
}

export type CompletionDiagnosticSink = (
  scope: CompletionDiagnosticScope,
  name: string,
  data: Record<string, unknown>,
) => void

const sensitive = (key: string) => {
  if (/count$/i.test(key)) return false
  const parts = key.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase().split(/[-_]/)
  return parts.some(part => ["text", "prompt", "term", "terms", "files", "content"].includes(part))
}

const clean = (value: unknown, key = "", depth = 0): unknown => {
  if (sensitive(key)) return "[redacted]"
  if (value == null || typeof value === "number" || typeof value === "boolean") return value
  if (typeof value === "string") return value.slice(0, 500)
  if (depth > 4) return "[truncated]"
  if (Array.isArray(value)) return value.slice(0, 50).map(item => clean(item, "", depth + 1))
  if (typeof value === "object") return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).slice(0, 50).map(([next, item]) => [next, clean(item, next, depth + 1)]),
  )
  return String(value)
}

export const createCompletionDiagnosticSink = (
  options: { path?: string; maxBytes?: number } = {},
): CompletionDiagnosticSink => (scope, name, data) => {
  try {
    appendCompletionDiagnostics([{ category: "server", name, data: clean({ ...scope, ...data }) }], options)
  } catch {
    // Diagnostics are best-effort and must never affect completion.
  }
}
