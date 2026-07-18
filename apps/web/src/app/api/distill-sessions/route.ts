import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../_response"

export { OPTIONS }

export async function GET() {
  try {
    return json({ sessions: runtime().db.listDocumentReadSessions() })
  } catch (error) {
    return failure(error)
  }
}
