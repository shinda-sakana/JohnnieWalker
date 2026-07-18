import { createOpenAI } from "@ai-sdk/openai"
import { generateText, Output } from "ai"
import { domainDistillResultSchema, reviewResultSchema } from "@browser-distill/shared"
import type { ModelGateway } from "./services"

export function createDeepSeekModel(apiKey = process.env.DEEPSEEK_API_KEY) {
  if (!apiKey) throw new Error("DEEPSEEK_API_KEY is not configured")
  const provider = createOpenAI({
    apiKey,
    baseURL: process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com",
  })
  return provider.chat(process.env.DEEPSEEK_MODEL ?? "deepseek-chat")
}

export function createDeepSeekGateway(apiKey = process.env.DEEPSEEK_API_KEY): ModelGateway {
  const requireKey = () => {
    if (!apiKey) throw new Error("DEEPSEEK_API_KEY is not configured")
  }
  const model = apiKey
    ? createDeepSeekModel(apiKey)
    : createOpenAI({ apiKey: "missing" }).chat("deepseek-chat")
  const generateJson = async <T>(prompt: string, parse: (value: unknown) => T): Promise<T> => {
    let retryFeedback = ""
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await generateText({
          model,
          output: Output.json(),
          prompt: `${prompt}${retryFeedback}`,
        })
        return parse(result.output)
      } catch (error) {
        if (attempt === 1) throw error
        const detail = error instanceof Error ? error.message : String(error)
        retryFeedback = `\n\nThe previous response was invalid: ${detail}. Return a corrected, complete JSON object that satisfies every required field.`
      }
    }
    throw new Error("Model JSON generation failed")
  }
  return {
    async distill(prompt) {
      requireKey()
      return generateJson(
        `${prompt}\n\nReturn only JSON with this exact shape: {"cards":[{"title":"...","summary":"...","keyPoints":["..."],"tags":["..."],"sourceContext":"..."}],"skillOperations":[{"operation":"create|update|unchanged","skillId":"required for update","slug":"required for create; optional for update/unchanged","name":"required for create; optional for update","summary":"required for create; optional for update","files":{"SKILL.md":"# Markdown","references/topic.md":"# Detail"},"changeSummary":"..."}]}. Cards may be an empty array when the trusted user requirement only calls for creating or updating Skills. For unchanged, omit files, name, summary, and slug. For create/update, include the complete desired file set and keep detailed knowledge in references loaded from SKILL.md with distill:ref fences. Updates may omit slug, name, and summary to retain the existing metadata.`,
        value => domainDistillResultSchema.parse(value),
      )
    },
    async review(prompt) {
      requireKey()
      return generateJson(
        `${prompt}\n\nReturn only JSON with this exact shape: {"skillName":"...","content":"...","rationale":"..."}.`,
        value => reviewResultSchema.parse(value),
      )
    },
  }
}
