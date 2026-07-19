import { createOpenAI } from "@ai-sdk/openai"
import { embedMany, generateText, Output } from "ai"
import {
  buildSkillQualityReviewPrompt,
  domainDistillResultSchema,
  cardReconciliationResultSchema,
  reviewResultSchema,
} from "@browser-distill/shared"
import type { ModelGateway } from "./services"
import { readModelConfig } from "./model-config"

function normalizeSlug(value: string, index: number) {
  const slug = value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
  return slug || `distilled-skill-${index + 1}`
}

function normalizeDistillOutput(value: unknown) {
  if (!value || typeof value !== "object") return value
  const output = value as Record<string, unknown>
  if (!Array.isArray(output.skillOperations)) return value
  return {
    ...output,
    skillOperations: output.skillOperations.map((entry, index) => {
      if (!entry || typeof entry !== "object") return entry
      const operation = entry as Record<string, unknown>
      const name = typeof operation.name === "string" ? operation.name.trim() : ""
      const kind = operation.operation
      return {
        ...operation,
        ...(kind === "create" && !operation.slug && name
          ? { slug: normalizeSlug(name, index) }
          : {}),
        ...(!operation.changeSummary
          ? {
              changeSummary:
                kind === "create"
                  ? `Created ${name || "skill"}`
                  : kind === "update"
                    ? `Updated ${name || "skill"}`
                    : "No skill changes",
            }
          : {}),
      }
    }),
  }
}

export function createDeepSeekModel(apiKey?: string) {
  const config = readModelConfig()
  const resolvedKey = apiKey ?? config.apiKey
  if (!resolvedKey) throw new Error("DEEPSEEK_API_KEY is not configured")
  const provider = createOpenAI({
    apiKey: resolvedKey,
    baseURL: config.baseURL,
  })
  return provider.chat(config.model)
}

export function createDeepSeekGateway(
  apiKey?: string,
  embeddingModelName = process.env.DEEPSEEK_EMBEDDING_MODEL?.trim(),
): ModelGateway {
  const config = readModelConfig()
  const resolvedKey = apiKey ?? config.apiKey
  const requireKey = () => {
    if (!resolvedKey) throw new Error("DEEPSEEK_API_KEY is not configured")
  }
  const provider = createOpenAI({
    apiKey: resolvedKey || "missing",
    baseURL: config.baseURL,
  })
  const model = provider.chat(config.model)
  const embeddingModel = embeddingModelName
    ? provider.embeddingModel(embeddingModelName)
    : undefined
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
  const distillOutputInstruction = `Return only JSON with this exact top-level shape: {"skillOperations":[{"operation":"create|update|unchanged","skillId":"required for update","slug":"required for create; optional for update/unchanged","name":"required for create; optional for update","summary":"required for create; optional for update","files":{"SKILL.md":"# Markdown","references/topic.md":"# Detail"},"changeSummary":"specific description of knowledge added, corrected, reorganized, or removed"}]}. Do not create or return knowledge cards or a cards field. For unchanged, omit files, name, summary, and slug. For create/update, include the complete desired file set and keep detailed knowledge in references loaded from SKILL.md with distill:ref fences. Updates may omit slug, name, and summary to retain the existing metadata.`
  const parseDistillResult = (value: unknown) =>
    domainDistillResultSchema.parse(normalizeDistillOutput(value))
  return {
    embeddingModel: embeddingModelName,
    async embedMany(values) {
      requireKey()
      if (!values.length) return []
      if (!embeddingModel)
        throw new Error("DEEPSEEK_EMBEDDING_MODEL is not configured for this provider")
      const result = await embedMany({ model: embeddingModel, values })
      return result.embeddings
    },
    async distill(prompt) {
      requireKey()
      const candidate = await generateJson(
        `${prompt}\n\n${distillOutputInstruction}`,
        parseDistillResult,
      )
      if (!candidate.skillOperations.some(operation => operation.operation !== "unchanged"))
        return candidate
      try {
        return await generateJson(
          `${buildSkillQualityReviewPrompt(prompt, candidate)}\n\n${distillOutputInstruction}`,
          parseDistillResult,
        )
      } catch (error) {
        console.warn("Skill quality review failed; using validated candidate", error)
        return candidate
      }
    },
    async review(prompt) {
      requireKey()
      return generateJson(
        `${prompt}\n\nReturn only JSON with this exact shape: {"skillName":"...","content":"...","rationale":"..."}.`,
        value => reviewResultSchema.parse(value),
      )
    },
    async reconcile(prompt) {
      requireKey()
      return generateJson(
        `${prompt}\n\nReturn only JSON as {"decisions":[...]}. Operations are create (card, changeReason, supportingSkills), revise (cardId, card, changeReason, supportingSkills), archive (cardId, reason), or unchanged (reason). supportingSkills entries require skillId and skillVersionId.`,
        value => cardReconciliationResultSchema.parse(value),
      )
    },
  }
}
