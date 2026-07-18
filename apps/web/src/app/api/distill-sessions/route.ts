import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../_response"

export { OPTIONS }

export async function GET(request: Request) {
  try {
    const url = new URL(request.url)
    return json({
      sessions: runtime().documentSessions.listSessions({
        status: url.searchParams.get("status") ?? undefined,
        domain: url.searchParams.get("domain") ?? undefined,
      }),
    })
  } catch (error) {
    return failure(error)
  }
}
