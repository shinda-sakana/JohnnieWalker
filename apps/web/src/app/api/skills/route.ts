import { skillInputSchema } from "@browser-distill/shared"
import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../_response"
export { OPTIONS }
export function GET() {
  return json({ skills: runtime().db.listSkills() })
}
export async function POST(request: Request) {
  try {
    const input = skillInputSchema.parse(await request.json())
    return json({ skill: runtime().db.createSkill(input.name, input.content, input.enabled) }, 201)
  } catch (e) {
    return failure(e)
  }
}
