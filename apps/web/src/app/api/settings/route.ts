import { settingsSchema } from "@browser-distill/shared"
import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../_response"
export { OPTIONS }
export function GET() {
  return json(runtime().db.getSettings())
}
export async function PATCH(request: Request) {
  try {
    return json(runtime().db.updateSettings(settingsSchema.parse(await request.json())))
  } catch (e) {
    return failure(e)
  }
}
