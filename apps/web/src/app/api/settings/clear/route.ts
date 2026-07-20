import { z } from "zod"
import { resetRuntime, runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../../_response"
export { OPTIONS }

const schema = z.object({ confirmation: z.literal("CLEAR ALL DATA") }).strict()

export async function DELETE(request: Request) {
  try {
    schema.parse(await request.json())
    const active = runtime()
    await active.cardWorker.stop()
    try {
      active.db.clearBusinessData()
      active.cardEvents.publish()
    } finally {
      await resetRuntime()
    }
    return json({ cleared: true })
  } catch (error) {
    return failure(error)
  }
}
