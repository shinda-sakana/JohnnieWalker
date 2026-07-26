import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../../../_response"
export { OPTIONS }

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { return json({ task: runtime().writingTasks.retry((await params).id) }, 202) }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes("three active")) return json({ error: message }, 409)
    return failure(error)
  }
}
