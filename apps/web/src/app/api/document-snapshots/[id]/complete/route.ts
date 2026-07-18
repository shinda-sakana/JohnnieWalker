import { z } from "zod"
import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../../../_response"
export { OPTIONS }

const inputSchema = z.object({
  chunks: z.number().int().min(1),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
})

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    return json(
      runtime().documentSessions.completeUpload(id, inputSchema.parse(await request.json())),
    )
  } catch (error) {
    return failure(error)
  }
}
