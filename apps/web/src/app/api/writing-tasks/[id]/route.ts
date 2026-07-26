import { z } from "zod"
import { runtime } from "@/server/runtime"
import { cors, failure, json, OPTIONS } from "../../_response"
export { OPTIONS }

type Context = { params: Promise<{ id: string }> }

export async function GET(_request: Request, { params }: Context) {
  try {
    const task = runtime().writingTasks.get((await params).id)
    if (!task) throw new Error("Writing task not found")
    return json({ task })
  } catch (error) { return failure(error) }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const input = z.object({ editedText: z.string().max(1_000_000) }).strict().parse(await request.json())
    return json({ task: runtime().writingTasks.updateEditedText((await params).id, input.editedText) })
  } catch (error) { return failure(error) }
}

export async function DELETE(_request: Request, { params }: Context) {
  try {
    const deleted = runtime().writingTasks.delete((await params).id)
    if (!deleted) throw new Error("Writing task not found")
    return new Response(null, { status: 204, headers: cors })
  } catch (error) { return failure(error) }
}
