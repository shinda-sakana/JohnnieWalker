import { pageInputSchema } from "@browser-distill/shared"
import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../_response"
export { OPTIONS }
export async function POST(request: Request) {
  try {
    return json(await runtime().services.distillPage(pageInputSchema.parse(await request.json())))
  } catch (e) {
    return failure(e)
  }
}
