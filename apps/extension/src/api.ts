import type {
  CompletionRequest,
  CompletionResponse,
  FeedbackPatch,
  KnowledgeCard,
  PageInput,
} from "@browser-distill/shared"
import { createCompletionMessageClient } from "./completion/message"
import { createCompletionStreamClient } from "./completion/stream-port"
import type { PreferenceSkillRecord } from "./preference-selection"

const base = "http://127.0.0.1:3000/api"

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    })
  } catch {
    throw new Error("本地服务未启动，请先运行 pnpm dev")
  }
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? "请求失败")
  return data
}

export type DomainSkillPreview = {
  id: string
  domain: string
  slug: string
  name: string
  summary: string
  expandedMarkdown: string
  latestDiff: { value: string; type: "added" | "removed" | "unchanged" }[]
}

export type DistillSession = {
  id?: string
  snapshotId?: string
  status: "queued" | "reading" | "distilling" | "succeeded" | "failed"
  phase: string
  toolCalls: number
  characters: number
  error?: string
  result?: unknown
  createdAt?: number
  updatedAt?: number
}

export const api = {
  health: () => request<{ ok: boolean }>("/health"),
  skills: () => request<{ skills: PreferenceSkillRecord[] }>("/skills"),
  complete: createCompletionMessageClient(async message => {
    const response = await chrome.runtime.sendMessage(message)
    if (!response?.ok) throw new Error(response?.error ?? "补全请求失败")
    return response.value
  }),
  streamCompletion: createCompletionStreamClient(name =>
    chrome.runtime.connect({ name }),
  ).start,
  distill: (page: PageInput) =>
    request<{ cards: KnowledgeCard[]; domain: string; domainSkillChanges: unknown[] }>("/distill", {
      method: "POST",
      body: JSON.stringify(page),
    }),
  feedback: (id: string, patch: FeedbackPatch) =>
    request<{ card: KnowledgeCard }>(`/cards/${id}/feedback`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  domainSkills: (url: string) =>
    request<{ domain: string; skills: DomainSkillPreview[] }>(
      `/domain-skills?url=${encodeURIComponent(url)}`,
    ),
  session: (id: string) =>
    request<{ session: DistillSession; events: unknown[] }>(`/distill-sessions/${id}`),
}
