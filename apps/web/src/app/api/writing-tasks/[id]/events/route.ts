import { writingTaskStreamEnvelopeSchema } from "@browser-distill/shared"
import { runtime } from "@/server/runtime"
import { cors } from "../../../_response"

export const dynamic = "force-dynamic"

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const taskId = (await params).id
  const after = Number(new URL(request.url).searchParams.get("after") ?? 0)
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false
      const send = (stored: { taskId: string; sequence: number; event: unknown }) => {
        if (closed) return
        const envelope = writingTaskStreamEnvelopeSchema.parse({
          taskId: stored.taskId,
          sequence: stored.sequence,
          event: stored.event,
        })
        controller.enqueue(encoder.encode(`id: ${envelope.sequence}\ndata: ${JSON.stringify(envelope)}\n\n`))
      }
      const unsubscribe = runtime().writingTasks.events.subscribe(taskId, Number.isFinite(after) ? after : 0, send)
      const heartbeat = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(": heartbeat\n\n"))
      }, 15_000)
      const close = () => {
        if (closed) return
        closed = true
        clearInterval(heartbeat)
        unsubscribe()
        try { controller.close() } catch { /* reader may already be cancelled */ }
      }
      request.signal.addEventListener("abort", close, { once: true })
    },
  })
  return new Response(stream, {
    headers: {
      ...cors,
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}
