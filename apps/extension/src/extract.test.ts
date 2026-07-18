import { describe, expect, it } from "vitest"
import { normalizePageText } from "./extract"
describe("page extraction", () => {
  it("collapses noise and whitespace", () => {
    expect(normalizePageText(" Title\n\n navigation   Useful paragraph \n footer ")).toBe(
      "Title navigation Useful paragraph footer",
    )
  })
  it("rejects unreadable pages", () => {
    expect(() => normalizePageText("tiny")).toThrow("readable")
  })
})
