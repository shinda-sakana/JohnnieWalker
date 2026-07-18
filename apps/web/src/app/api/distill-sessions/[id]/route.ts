import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../../_response"
export { OPTIONS }

export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const session = runtime().documentSessions.getSession(id)
    if (!session) throw new Error("Document read session not found")
    return json({ session, events: runtime().documentSessions.events(id) })
  } catch (error) {
    return failure(error)
  }
}
