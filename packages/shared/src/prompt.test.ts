import { describe, expect, it } from "vitest"
import { buildDistillPrompt, buildReviewPrompt } from "./index"

describe("prompt builders", () => {
  it("includes enabled personalization skills", () => {
    const prompt = buildDistillPrompt(
      { title: "Page", url: "https://example.com", content: "Readable content" },
      [{ name: "Focus", content: "Prefer implementation details" }],
    )
    expect(prompt).toContain("Prefer implementation details")
    expect(prompt).toContain("Readable content")
  })

  it("includes feedback in a review prompt", () => {
    const prompt = buildReviewPrompt(
      [{ cardTitle: "Caching", signal: "like" }],
      "Current preferences",
    )
    expect(prompt).toContain("Caching")
    expect(prompt).toContain("like")
  })
})
