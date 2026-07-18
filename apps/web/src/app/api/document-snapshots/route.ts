import { z } from "zod"
import { runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../_response"
export { OPTIONS }

const inputSchema = z.object({
  title: z.string().trim().min(1).max(500),
  url: z.string().url(),
  expectedSize: z
    .number()
    .int()
    .min(1)
    .max(20 * 1024 * 1024),
})

export async function POST(request: Request) {
  try {
    return json(runtime().documentSessions.createUpload(inputSchema.parse(await request.json())))
  } catch (error) {
    return failure(error)
  }
}
