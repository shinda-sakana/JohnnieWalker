import { runtime } from "@/server/runtime"
import { createCardSnapshotStream } from "@/server/card-stream"

export const dynamic = "force-dynamic"

export function GET(request: Request) {
  const activeRuntime = runtime()
  const stream = createCardSnapshotStream({
    getSnapshot: activeRuntime.getCardSnapshot,
    subscribe: activeRuntime.cardEvents.subscribe,
    signal: request.signal,
  })
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  })
}
