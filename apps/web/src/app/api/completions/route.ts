import { completionRequestSchema } from "@browser-distill/shared"
import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../_response"

export { OPTIONS }

export async function POST(request: Request) {
  try {
    return json(
      await runtime().completions.complete(completionRequestSchema.parse(await request.json())),
    )
  } catch (error) {
    return failure(error)
  }
}
