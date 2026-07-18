import { runtime } from "@/server/runtime"
import { json, OPTIONS } from "../_response"
export { OPTIONS }
export function GET() {
  return json({ cards: runtime().db.listCards() })
}
