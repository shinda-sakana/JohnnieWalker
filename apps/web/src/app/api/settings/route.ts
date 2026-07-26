import { z } from "zod"
import { publicModelConfig, writeModelConfig } from "@/server/model-config"
import { resetRuntime, runtime } from "@/server/runtime"
import { failure, json, OPTIONS } from "../_response"

export { OPTIONS }

const updateSchema = z
  .object({
    similarityThreshold: z.number().gt(0).max(1),
    topK: z.number().int().min(1).max(50),
    apiKey: z.string().trim().max(500).optional(),
    model: z.string().trim().min(1).max(200),
    embeddingModel: z.string().trim().max(200).optional(),
    baseURL: z.string().trim().url().max(500),
  })
  .strict()

export function GET() {
  return json({ ...runtime().db.getSettings(), ...publicModelConfig() })
}

export async function PATCH(request: Request) {
  try {
    const input = updateSchema.parse(await request.json())
    const settings = runtime().db.updateSettings({
      similarityThreshold: input.similarityThreshold,
      topK: input.topK,
    })
    const model = writeModelConfig(undefined, {
      apiKey: input.apiKey || undefined,
      model: input.model,
      embeddingModel: input.embeddingModel,
      baseURL: input.baseURL,
    })
    await resetRuntime()
    return json({ ...settings, ...publicModelConfig(model) })
  } catch (error) {
    return failure(error)
  }
}
