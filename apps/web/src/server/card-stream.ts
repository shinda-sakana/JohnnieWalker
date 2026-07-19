export type CardSnapshot = {
  revision: number
  queue: { total: number; pending: number; processing: number; retryWait: number }
  currentSkill: { id: string; name: string } | null
  retryCount: number
}

export function createCardSnapshotProvider(db: DistillDatabase, revision: () => number) {
  return (): CardSnapshot => {
    const queue = db.listKnowledgeSkillQueue()
    const current = queue.find(item => item.status === "processing") ?? null
    const skill = current ? db.getDomainSkillById(current.skillId) : undefined
    return {
      revision: revision(),
      queue: {
        total: queue.length,
        pending: queue.filter(item => item.status === "pending").length,
        processing: queue.filter(item => item.status === "processing").length,
        retryWait: queue.filter(item => item.status === "retry_wait").length,
      },
      currentSkill: current ? { id: current.skillId, name: skill?.name ?? current.skillId } : null,
      retryCount: current?.attempts ?? Math.max(0, ...queue.map(item => item.attempts)),
    }
  }
}

type Schedule = (callback: () => void, milliseconds: number) => unknown

export function createCardSnapshotStream(options: {
  getSnapshot: () => CardSnapshot
  subscribe: (listener: () => void) => () => void
  signal: AbortSignal
  heartbeatMs?: number
  pollMs?: number
  schedule?: Schedule
  clearSchedule?: (handle: unknown) => void
}) {
  const encoder = new TextEncoder()
  const schedule: Schedule = options.schedule ?? ((callback, ms) => setInterval(callback, ms))
  const clearSchedule = options.clearSchedule ?? (handle => clearInterval(handle as NodeJS.Timeout))
  let cancelStream: () => void = () => undefined
  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      let lastSnapshot = ""
      let unsubscribe: () => void = () => undefined
      const scheduled: unknown[] = []
      const cleanup = () => {
        if (closed) return
        closed = true
        scheduled.forEach(clearSchedule)
        unsubscribe()
        options.signal.removeEventListener("abort", close)
      }
      const close = () => {
        cleanup()
        controller.close()
      }
      const send = () => {
        if (closed) return
        let detail: CardSnapshot
        try {
          detail = options.getSnapshot()
        } catch {
          close()
          return
        }
        const serialized = JSON.stringify(detail)
        if (serialized === lastSnapshot) return
        lastSnapshot = serialized
        controller.enqueue(encoder.encode(`event: snapshot\ndata: ${serialized}\n\n`))
      }
      cancelStream = cleanup
      unsubscribe = options.subscribe(send)
      options.signal.addEventListener("abort", close, { once: true })
      if (options.signal.aborted) return close()
      scheduled.push(
        schedule(() => {
          if (!closed) controller.enqueue(encoder.encode(": heartbeat\n\n"))
        }, options.heartbeatMs ?? 15_000),
        schedule(send, options.pollMs ?? 2_000),
      )
      send()
    },
    cancel() {
      cancelStream()
    },
  })
}
import type { DistillDatabase } from "@browser-distill/db"
