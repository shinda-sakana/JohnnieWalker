export type TimelineFilter = "all" | "model" | "access" | "document" | "error"

export type TimelineMessage = {
  id: number
  stepIndex: number
  role: string
  kind: string
  content: unknown
  toolName?: string
  toolCallId?: string
  createdAt: number
}

export type TimelineEvent = {
  id: number
  type: string
  input: unknown
  outputSummary: string
  nodeIds: string[]
  characters: number
  createdAt: number
}

export type TimelineEntry = {
  key: string
  source: "message" | "event"
  category: Exclude<TimelineFilter, "all">
  kind: string
  toolName?: string
  title: string
  subtitle?: string
  content: unknown
  createdAt: number
  characters?: number
}

function messageCategory(kind: string): TimelineEntry["category"] {
  if (kind === "error") return "error"
  if (kind === "tool-call") return "access"
  if (kind === "tool-result") return "document"
  return "model"
}

function messageTitle(message: TimelineMessage) {
  if (message.kind === "tool-call") return "访问文档"
  if (message.kind === "tool-result") return "文档返回"
  if (message.kind === "completion") return "蒸馏完成"
  if (message.kind === "error") return "运行错误"
  if (message.role === "assistant") return "模型回复"
  if (message.role === "system") return "Agent 系统指令"
  return "探索目标"
}

export function buildTimeline(
  messages: TimelineMessage[],
  events: TimelineEvent[],
): TimelineEntry[] {
  const messageEntries = messages.map(message => ({
    key: `message-${message.id}`,
    source: "message" as const,
    category: messageCategory(message.kind),
    kind: message.kind,
    toolName: message.toolName,
    title: messageTitle(message),
    subtitle: message.stepIndex >= 0 ? `第 ${message.stepIndex + 1} 轮` : undefined,
    content: message.content,
    createdAt: message.createdAt,
  }))
  const eventEntries = events.map(event => ({
    key: `event-${event.id}`,
    source: "event" as const,
    category: "document" as const,
    kind: "document-event",
    toolName: event.type,
    title: "文档访问记录",
    subtitle: event.nodeIds.length ? `${event.nodeIds.length} 个节点` : undefined,
    content: { input: event.input, output: event.outputSummary, nodeIds: event.nodeIds },
    createdAt: event.createdAt,
    characters: event.characters,
  }))
  return [...messageEntries, ...eventEntries].sort(
    (left, right) => left.createdAt - right.createdAt || left.key.localeCompare(right.key),
  )
}

export function filterTimeline(entries: TimelineEntry[], filter: TimelineFilter) {
  return filter === "all" ? entries : entries.filter(entry => entry.category === filter)
}

function record(value: unknown): Record<string, any> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {}
}

function compact(value: unknown, limit = 240) {
  const text = typeof value === "string" ? value : JSON.stringify(value)
  if (!text) return ""
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

export function summarizeTimelineEntry(entry: TimelineEntry): Array<[string, string]> {
  const content = record(entry.content)
  const input = record(content.input)
  const output = record(content.output)
  const nodeIds = (content.nodeIds ?? input.nodeIds ?? [input.nodeId]).filter?.(Boolean) ?? []
  const fields: Array<[string, string]> = []
  if (entry.toolName) fields.push(["函数", entry.toolName])
  if (entry.category === "error" && content.logId) fields.push(["Log ID", content.logId])
  if (nodeIds.length) fields.push(["节点", nodeIds.join(", ")])

  if (entry.category === "model") {
    const message = compact(content.text ?? content.message ?? entry.content)
    if (message) fields.push([entry.kind === "prompt" ? "目标" : "内容", message])
  } else if (entry.category === "access") {
    const region = input.regionId ?? input.region ?? input.path
    const query = input.query ?? input.selector
    if (region) fields.push(["区域", compact(region)])
    if (query) fields.push(["查询", compact(query)])
  } else if (entry.category === "document") {
    const result = output.content ?? content.output ?? content.content
    if (result) fields.push(["返回", compact(result, 360)])
  } else if (entry.category === "error") {
    fields.push(["错误", compact(content.message ?? entry.content, 360)])
  }
  return fields
}

export function errorLogId(entry: TimelineEntry, sessionId: string) {
  const content = record(entry.content)
  if (typeof content.logId === "string" && content.logId.trim()) return content.logId.trim()
  const sessionPart = sessionId
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, 8)
    .toUpperCase()
  const entryPart = entry.key
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, 10)
    .toUpperCase()
  return `LOG-${sessionPart || "SESSION"}-${entryPart || "ERROR"}`
}

export function buildErrorReport(entry: TimelineEntry, sessionId: string, phase: string) {
  const content = record(entry.content)
  const message = compact(content.message ?? entry.content, 20_000)
  return [
    `Log ID: ${errorLogId(entry, sessionId)}`,
    `Session: ${sessionId}`,
    `Phase: ${phase}`,
    `Time: ${new Date(entry.createdAt).toISOString()}`,
    `Error: ${message}`,
  ].join("\n")
}
