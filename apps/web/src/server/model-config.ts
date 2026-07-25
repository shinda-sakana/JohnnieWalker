import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

export type ModelConfig = {
  apiKey: string
  model: string
  embeddingModel: string
  baseURL: string
  apiKeyConfigured: boolean
  apiKeyHint: string
}

type ModelConfigInput = Partial<
  Pick<ModelConfig, "apiKey" | "model" | "embeddingModel" | "baseURL">
>
type ModelEnvironment = Record<string, string | undefined>

export function modelConfigPath() {
  return process.env.MODEL_CONFIG_PATH ?? resolve(process.cwd(), "data/model-config.json")
}

function storedConfig(path: string): ModelConfigInput {
  if (!existsSync(path)) return {}
  try {
    return JSON.parse(readFileSync(path, "utf8")) as ModelConfigInput
  } catch {
    return {}
  }
}

export function readModelConfig(
  path = modelConfigPath(),
  environment: ModelEnvironment = process.env,
): ModelConfig {
  const stored = storedConfig(path)
  const apiKey = stored.apiKey?.trim() || environment.DEEPSEEK_API_KEY?.trim() || ""
  const model = stored.model?.trim() || environment.DEEPSEEK_MODEL?.trim() || "deepseek-v4-flash"
  const embeddingModel =
    stored.embeddingModel !== undefined
      ? stored.embeddingModel.trim()
      : (environment.DEEPSEEK_EMBEDDING_MODEL?.trim() ?? "")
  const baseURL =
    stored.baseURL?.trim() || environment.DEEPSEEK_BASE_URL?.trim() || "https://api.deepseek.com"
  return {
    apiKey,
    model,
    embeddingModel,
    baseURL,
    apiKeyConfigured: Boolean(apiKey),
    apiKeyHint: apiKey ? apiKey.slice(-4) : "",
  }
}

export function writeModelConfig(path = modelConfigPath(), input: ModelConfigInput) {
  const current = readModelConfig(path)
  const next = {
    apiKey: input.apiKey?.trim() || current.apiKey,
    model: input.model?.trim() || current.model,
    embeddingModel:
      input.embeddingModel === undefined ? current.embeddingModel : input.embeddingModel.trim(),
    baseURL: input.baseURL?.trim() || current.baseURL,
  }
  mkdirSync(dirname(path), { recursive: true })
  const temporaryPath = `${path}.tmp`
  writeFileSync(temporaryPath, `${JSON.stringify(next, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  })
  renameSync(temporaryPath, path)
  return readModelConfig(path)
}

export function publicModelConfig(config = readModelConfig()) {
  return {
    model: config.model,
    embeddingModel: config.embeddingModel,
    retrievalMode: config.embeddingModel ? ("embedding" as const) : ("keywords" as const),
    baseURL: config.baseURL,
    apiKeyConfigured: config.apiKeyConfigured,
    apiKeyHint: config.apiKeyHint,
  }
}
