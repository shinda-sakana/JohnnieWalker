import { feedbackPatchSchema } from "@browser-distill/shared"
import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../../../_response"
export { OPTIONS }
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    return json({
      card: runtime().db.updateFeedback(id, feedbackPatchSchema.parse(await request.json())),
    })
  } catch (e) {
    return failure(e)
  }
}
