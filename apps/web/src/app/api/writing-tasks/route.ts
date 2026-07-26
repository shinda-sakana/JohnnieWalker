import { writingTaskCreateSchema, writingTaskStatusSchema } from "@browser-distill/shared"
import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../_response"
export { OPTIONS }

export async function POST(request: Request) {
  try {
    const task = runtime().writingTasks.create(writingTaskCreateSchema.parse(await request.json()))
    return json({ task }, 202)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes("three active")) return json({ error: message }, 409)
    return failure(error)
  }
}

export function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams
    const statusValue = query.get("status")
    const status = statusValue ? writingTaskStatusSchema.parse(statusValue) : undefined
    const limitValue = query.get("limit")
    const beforeValue = query.get("before")
    const tasks = runtime().writingTasks.list({
      url: query.get("url") ?? undefined,
      status,
      limit: limitValue ? Number(limitValue) : undefined,
      before: beforeValue ? Number(beforeValue) : undefined,
    })
    return json({ tasks })
  } catch (error) {
    return failure(error)
  }
}
