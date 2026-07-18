import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../../../_response"
export { OPTIONS }

export async function POST(_: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    return json(runtime().documentSessions.rerun(id))
  } catch (error) {
    return failure(error)
  }
}
