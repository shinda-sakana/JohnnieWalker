import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../_response"
export { OPTIONS }
export function GET() {
  return json({ reviews: runtime().db.listReviews() })
}
export async function POST() {
  try {
    return json(await runtime().services.runReview("manual"))
  } catch (e) {
    return failure(e)
  }
}
