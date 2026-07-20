import { describe, expect, it } from "vitest"
import { canClearAllData } from "./data-reset"
describe("data reset confirmation", () => {
  it("requires the exact destructive confirmation phrase", () => {
    expect(canClearAllData("clear all data")).toBe(false)
    expect(canClearAllData("CLEAR ALL DATA")).toBe(true)
  })
})
