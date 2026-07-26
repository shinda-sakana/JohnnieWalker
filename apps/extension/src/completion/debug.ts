export type CompletionDebugCategory = "dom" | "input" | "anchor" | "session" | "effect" | "request" | "popup" | "insertion" | "latency" | "structure" | "error"
export type CompletionDebugSink = (category: CompletionDebugCategory, name: string, data: Record<string, unknown>) => void

const marker = 'meta[name="browser-distill-completion-playground"][content="1"]'

export function isCompletionDebugPage(location: Pick<URL, "hostname" | "searchParams">, document: Pick<Document, "querySelector">) {
  return (location.hostname === "localhost" || location.hostname === "127.0.0.1") &&
    location.searchParams.get("completionDebug") === "1" && Boolean(document.querySelector(marker))
}

const sensitiveKey = /authorization|cookie|token|api[-_]?key|password|form[-_]?value|text|prompt|terms?|skill[-_]?content|files/i

const clean = (value: unknown, key = "", depth = 0): unknown => {
  if (sensitiveKey.test(key)) return "[redacted]"
  if (typeof value === "string") return value.length > 500 ? `${value.slice(0, 500)}…` : value
  if (value == null || typeof value === "number" || typeof value === "boolean") return value
  if (depth > 4) return "[truncated]"
  if (Array.isArray(value)) return value.slice(0, 50).map(item => clean(item, "", depth + 1))
  if (typeof value === "object")
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).slice(0, 50)
      .map(([next, item]) => [next, clean(item, next, depth + 1)]))
  return String(value)
}

type DebugEventTarget = { dispatchEvent(event: Event): boolean; CustomEvent: typeof CustomEvent }

export function createDomDebugSink(target: DebugEventTarget): CompletionDebugSink {
  return (category, name, data) => target.dispatchEvent(new target.CustomEvent("browser-distill:completion-debug", {
    detail: { category, name, data: clean(data) },
  }))
}

const realPageCategories = new Set<CompletionDebugCategory>(["request", "popup", "latency", "structure", "error"])

type PersistedDebugEntry = {
  timestamp: number
  category: CompletionDebugCategory
  name: string
  data: unknown
}

export function createConsoleDebugSink(target: Pick<Console, "debug">): CompletionDebugSink {
  return (category, name, data) => {
    if (!realPageCategories.has(category)) return
    target.debug("[BrowserDistill:completion]", { category, name, data: clean(data) })
  }
}

export function createRemoteDebugSink(options: {
  sendBatch(entries: PersistedDebugEntry[]): Promise<unknown>
  setTimer?: (callback: () => void, delay: number) => unknown
}): CompletionDebugSink {
  const setTimer = options.setTimer ?? ((callback, delay) => globalThis.setTimeout(callback, delay))
  let queued: PersistedDebugEntry[] = []
  let timer: unknown
  const flush = () => {
    timer = undefined
    const entries = queued
    queued = []
    if (entries.length) {
      try {
        void options.sendBatch(entries).catch(() => undefined)
      } catch {
        // A content script can outlive an extension reload.
      }
    }
  }
  return (category, name, data) => {
    if (!realPageCategories.has(category)) return
    queued.push({ timestamp: Date.now(), category, name, data: clean(data) })
    if (queued.length >= 50) {
      flush()
      return
    }
    timer ??= setTimer(flush, 250)
  }
}
