import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../../../../_response"
export { OPTIONS }

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string; index: string }> },
) {
  try {
    const { id, index: rawIndex } = await context.params
    const index = Number(rawIndex)
    return json(
      runtime().documentSessions.putChunk(id, index, new Uint8Array(await request.arrayBuffer())),
    )
  } catch (error) {
    return failure(error)
  }
}
