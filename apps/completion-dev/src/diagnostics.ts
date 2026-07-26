export type DebugSource = "playground" | "extension"
export type DebugCategory = "dom" | "input" | "anchor" | "session" | "effect" | "request" | "popup" | "insertion" | "latency" | "error"
export type CompletionDebugEntry = { sequence: number; timestamp: number; source: DebugSource; category: DebugCategory; name: string; data: Record<string, unknown> }
export type DiagnosticStore = ReturnType<typeof createDiagnosticStore>

const secret = /authorization|cookie|token|api[-_]?key/i
function sanitize(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.length > 500 ? `${value.slice(0, 500)}…` : value
  if (typeof value === "number" || typeof value === "boolean" || value == null) return value
  if (depth >= 5) return "[truncated]"
  if (Array.isArray(value)) return value.slice(0, 50).map(item => sanitize(item, depth + 1))
  if (typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 50).map(([key, item]) => [key, secret.test(key) ? "[redacted]" : sanitize(item, depth + 1)]))
  return String(value)
}
export const sanitizeDebugData = (value: Record<string, unknown>) => sanitize(value) as Record<string, unknown>

export function createDiagnosticStore(capacity = 2_000) {
  let sequence = 0; let entries: CompletionDebugEntry[] = []; const listeners = new Set<() => void>()
  const notify = () => listeners.forEach(listener => listener())
  return {
    append(source: DebugSource, category: DebugCategory, name: string, data: Record<string, unknown>) { entries.push({ sequence: ++sequence, timestamp: Date.now(), source, category, name, data: sanitizeDebugData(data) }); if (entries.length > capacity) entries = entries.slice(-capacity); notify() },
    clear() { entries = []; notify() },
    snapshot: () => entries.slice(),
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
  }
}
export function filterEntries(entries: CompletionDebugEntry[], filters: { source?: DebugSource | "all"; category?: DebugCategory | "all"; search?: string }) { const search=(filters.search??"").toLowerCase(); return entries.filter(entry => (!filters.source || filters.source === "all" || entry.source === filters.source) && (!filters.category || filters.category === "all" || entry.category === filters.category) && (!search || JSON.stringify(entry).toLowerCase().includes(search))) }
