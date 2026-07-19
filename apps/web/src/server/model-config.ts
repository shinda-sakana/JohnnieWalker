import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

export type ModelConfig = {
  apiKey: string
  model: string
  baseURL: string
  apiKeyConfigured: boolean
  apiKeyHint: string
}

type ModelConfigInput = Partial<Pick<ModelConfig, "apiKey" | "model" | "baseURL">>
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
  const model = stored.model?.trim() || environment.DEEPSEEK_MODEL?.trim() || "deepseek-chat"
  const baseURL =
    stored.baseURL?.trim() || environment.DEEPSEEK_BASE_URL?.trim() || "https://api.deepseek.com"
  return {
    apiKey,
    model,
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
    baseURL: config.baseURL,
    apiKeyConfigured: config.apiKeyConfigured,
    apiKeyHint: config.apiKeyHint,
  }
}
