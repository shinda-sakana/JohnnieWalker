import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../../_response"
export { OPTIONS }

export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const detail = runtime().documentSessions.getSessionDetail(id)
    if (!detail) throw new Error("Document read session not found")
    return json(detail)
  } catch (error) {
    return failure(error)
  }
}
