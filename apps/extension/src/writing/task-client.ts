import {
  writingTaskSchema,
  writingTaskStreamEnvelopeSchema,
  type WritingTask,
  type WritingTaskCreate,
  type WritingTaskStreamEnvelope,
} from "@browser-distill/shared"

type EventSourceLike = {
  onmessage: ((event: any) => void) | null
  onerror: (() => void) | null
  close(): void
}

const baseUrl = "http://127.0.0.1:3000/api/writing-tasks"

export function createWritingTaskClient(dependencies: {
  fetch?: typeof fetch
  eventSourceFactory?: (url: string) => EventSourceLike
  setTimer?: (callback: () => void, delay: number) => unknown
} = {}) {
  const fetchImpl = dependencies.fetch ?? fetch
  const eventSourceFactory: (url: string) => EventSourceLike =
    dependencies.eventSourceFactory ?? (url => new EventSource(url) as unknown as EventSourceLike)
  const setTimer = dependencies.setTimer ?? ((callback, delay) => setTimeout(callback, delay))
  const request = async (path: string, init?: RequestInit) => {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    })
    const body = response.status === 204 ? undefined : await response.json()
    if (!response.ok) throw new Error(body?.error ?? `Writing request failed with ${response.status}`)
    return body
  }
  return {
    async create(input: WritingTaskCreate) {
      return writingTaskSchema.parse((await request("", { method: "POST", body: JSON.stringify(input) })).task)
    },
    async list(url?: string) {
      const query = url ? `?url=${encodeURIComponent(url)}` : ""
      const body = await request(query)
      return (body.tasks as unknown[]).map(task => writingTaskSchema.parse(task))
    },
    async update(id: string, editedText: string) {
      return writingTaskSchema.parse((await request(`/${id}`, { method: "PATCH", body: JSON.stringify({ editedText }) })).task)
    },
    async cancel(id: string) {
      return writingTaskSchema.parse((await request(`/${id}/cancel`, { method: "POST" })).task)
    },
    async retry(id: string) {
      return writingTaskSchema.parse((await request(`/${id}/retry`, { method: "POST" })).task)
    },
    async delete(id: string) { await request(`/${id}`, { method: "DELETE" }) },
    subscribe(taskId: string, listener: (event: WritingTaskStreamEnvelope) => void) {
      let disposed = false
      let cursor = 0
      let source: EventSourceLike | undefined
      const connect = () => {
        if (disposed) return
        const next = eventSourceFactory(`${baseUrl}/${taskId}/events?after=${cursor}`)
        source = next
        next.onmessage = event => {
          const envelope = writingTaskStreamEnvelopeSchema.parse(JSON.parse(event.data))
          if (envelope.sequence <= cursor) return
          cursor = envelope.sequence
          listener(envelope)
        }
        next.onerror = () => {
          next.close()
          setTimer(connect, 1_000)
        }
      }
      connect()
      return () => { disposed = true; source?.close() }
    },
    async captureAnchor(tabId: number) {
      return chrome.tabs.sendMessage(tabId, { type: "writing-capture-anchor" }, { frameId: 0 })
    },
    async checkAnchor(tabId: number, anchorId: string) {
      return chrome.tabs.sendMessage(tabId, { type: "writing-check-anchor", anchorId }, { frameId: 0 })
    },
    async insert(tabId: number, anchorId: string, text: string) {
      return chrome.tabs.sendMessage(tabId, { type: "writing-insert", anchorId, text }, { frameId: 0 })
    },
  }
}

export type WritingTaskClient = ReturnType<typeof createWritingTaskClient>
export type { WritingTask }
