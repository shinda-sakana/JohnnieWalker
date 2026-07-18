import { describe, expect, it } from "vitest"
import { normalizePageText, toPageInput } from "./extract"
describe("page extraction", () => {
  it("collapses noise and whitespace", () => {
    expect(normalizePageText(" Title\n\n navigation   Useful paragraph \n footer ")).toBe(
      "Title navigation Useful paragraph footer",
    )
  })
  it("rejects unreadable pages", () => {
    expect(() => normalizePageText("tiny")).toThrow("readable")
  })

  it("rejects an invalid extracted page URL", () => {
    expect(() =>
      toPageInput({ title: "Page", url: "chrome://extensions", content: "Readable content" }),
    ).toThrow("http")
  })
})
