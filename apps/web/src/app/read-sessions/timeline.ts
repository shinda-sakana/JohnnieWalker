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

export function buildTimeline(
  messages: TimelineMessage[],
  events: TimelineEvent[],
): TimelineEntry[] {
  const messageEntries = messages.map(message => ({
    key: `message-${message.id}`,
    source: "message" as const,
    category: messageCategory(message.kind),
    title:
      message.kind === "tool-call"
        ? `访问文档 · ${message.toolName}`
        : message.kind === "tool-result"
          ? `文档返回 · ${message.toolName}`
          : message.kind === "completion"
            ? "蒸馏完成"
            : message.kind === "error"
              ? "运行错误"
              : message.role === "assistant"
                ? "模型回复"
                : message.role === "system"
                  ? "Agent 系统指令"
                  : "探索目标",
    subtitle: message.stepIndex >= 0 ? `第 ${message.stepIndex + 1} 轮` : undefined,
    content: message.content,
    createdAt: message.createdAt,
  }))
  const eventEntries = events.map(event => ({
    key: `event-${event.id}`,
    source: "event" as const,
    category: "document" as const,
    title: `文档访问记录 · ${event.type}`,
    subtitle: event.nodeIds.length ? `节点 ${event.nodeIds.join(", ")}` : undefined,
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
