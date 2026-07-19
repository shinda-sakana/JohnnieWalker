import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { readModelConfig, writeModelConfig } from "./model-config"

describe("model config", () => {
  it("uses environment values when no local config exists and never exposes the key", () => {
    const path = join(mkdtempSync(join(tmpdir(), "browser-distill-model-")), "model.json")
    const config = readModelConfig(path, {
      DEEPSEEK_API_KEY: "sk-environment-secret",
      DEEPSEEK_MODEL: "deepseek-reasoner",
      DEEPSEEK_BASE_URL: "https://api.deepseek.com",
    })

    expect(config).toMatchObject({
      apiKey: "sk-environment-secret",
      apiKeyConfigured: true,
      apiKeyHint: "cret",
      model: "deepseek-reasoner",
    })
  })

  it("preserves an existing key when an update omits apiKey", () => {
    const path = join(mkdtempSync(join(tmpdir(), "browser-distill-model-")), "model.json")
    writeModelConfig(path, {
      apiKey: "sk-local-secret",
      model: "deepseek-chat",
      baseURL: "https://api.deepseek.com",
    })
    writeModelConfig(path, { model: "deepseek-reasoner", baseURL: "https://api.deepseek.com" })

    const stored = JSON.parse(readFileSync(path, "utf8"))
    expect(stored).toEqual({
      apiKey: "sk-local-secret",
      model: "deepseek-reasoner",
      baseURL: "https://api.deepseek.com",
    })
  })
})
