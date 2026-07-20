import { runtime } from "@/server/runtime"
import { createSessionSnapshotStream } from "@/server/session-stream"
import { failure } from "../../../_response"

export const dynamic = "force-dynamic"

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const current = runtime().documentSessions.getSessionDetail(id)
    if (!current) throw new Error("Document read session not found")
    const stream = createSessionSnapshotStream({
      getDetail: () => runtime().documentSessions.getSessionLiveDetail(id),
      subscribe: listener => runtime().sessionEvents.subscribe(id, listener),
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
  } catch (error) {
    return failure(error)
  }
}
