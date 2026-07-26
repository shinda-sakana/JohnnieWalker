import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../../../_response"
export { OPTIONS }

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try { return json({ task: runtime().writingTasks.cancel((await params).id) }) }
  catch (error) { return failure(error) }
}
