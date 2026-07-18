import { z } from "zod"
import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../../_response"
export { OPTIONS }
const patchSchema = z.object({
  enabled: z.boolean().optional(),
  content: z.string().trim().min(1).max(12_000).optional(),
  rationale: z.string().default("manual edit"),
})
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params,
      input = patchSchema.parse(await request.json()),
      db = runtime().db
    if (input.enabled !== undefined) db.setSkillEnabled(id, input.enabled)
    if (input.content) db.addSkillVersion(id, input.content, input.rationale)
    return json({ skill: db.listSkills().find(s => s.id === id) })
  } catch (e) {
    return failure(e)
  }
}
