import { describe, expect, it, vi } from "vitest"
import { readCompletionEnabled, setCompletionEnabled } from "./settings"

describe("writing completion setting", () => {
  it("defaults completion off and persists explicit changes", async () => {
    const values: Record<string, unknown> = {}
    const storage = {
      get: vi.fn(async (key: string) => ({ [key]: values[key] })),
      set: vi.fn(async (input: Record<string, unknown>) => { Object.assign(values, input) }),
    }
    expect(await readCompletionEnabled(storage)).toBe(false)
    await setCompletionEnabled(storage, true)
    expect(await readCompletionEnabled(storage)).toBe(true)
  })
})
