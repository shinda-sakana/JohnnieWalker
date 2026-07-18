type SessionDetail = {
  session: { status: string; updatedAt: number }
  messages: Array<{ id: number }>
  events: Array<{ id: number }>
  [key: string]: unknown
}

function cursor(detail: SessionDetail) {
  return `${detail.session.updatedAt}:${detail.messages.at(-1)?.id ?? 0}:${detail.events.at(-1)?.id ?? 0}`
}

export function createSessionSnapshotStream(options: {
  getDetail: () => SessionDetail | undefined
  subscribe: (listener: () => void) => () => void
  signal: AbortSignal
  heartbeatMs?: number
  pollMs?: number
}) {
  const encoder = new TextEncoder()
  let cancelStream: () => void = () => undefined
  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      let lastCursor = ""
      let unsubscribe: () => void = () => undefined
      let heartbeat: ReturnType<typeof setInterval> | undefined
      let poll: ReturnType<typeof setInterval> | undefined
      const cleanup = () => {
        if (closed) return
        closed = true
        if (heartbeat) clearInterval(heartbeat)
        if (poll) clearInterval(poll)
        unsubscribe()
        options.signal.removeEventListener("abort", close)
      }
      const close = () => {
        cleanup()
        controller.close()
      }
      cancelStream = cleanup
      const send = () => {
        if (closed) return
        const detail = options.getDetail()
        if (!detail) return close()
        const nextCursor = cursor(detail)
        if (nextCursor === lastCursor) return
        lastCursor = nextCursor
        let payload = `event: snapshot\ndata: ${JSON.stringify(detail)}\n\n`
        if (["succeeded", "failed"].includes(detail.session.status))
          payload += `event: complete\ndata: ${JSON.stringify({ status: detail.session.status })}\n\n`
        controller.enqueue(encoder.encode(payload))
        if (["succeeded", "failed"].includes(detail.session.status)) queueMicrotask(close)
      }
      unsubscribe = options.subscribe(send)
      options.signal.addEventListener("abort", close, { once: true })
      heartbeat = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(": heartbeat\n\n"))
      }, options.heartbeatMs ?? 15_000)
      poll = setInterval(send, options.pollMs ?? 2_000)
      send()
    },
    cancel() {
      cancelStream()
    },
  })
}
