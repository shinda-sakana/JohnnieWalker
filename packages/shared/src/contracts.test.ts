import { describe, expect, it } from "vitest"
import { knowledgeCardSchema, pageInputSchema } from "./index"

describe("shared contracts", () => {
  it("rejects a page without readable content", () => {
    expect(pageInputSchema.safeParse({ title: "Empty", url: "https://example.com", content: "  " }).success).toBe(false)
  })

  it("accepts a structured knowledge card", () => {
    const parsed = knowledgeCardSchema.parse({
      title: "A useful idea",
      summary: "A concise explanation.",
      keyPoints: ["First point"],
      tags: ["example"],
      sourceContext: "Example section"
    })
    expect(parsed.keyPoints).toHaveLength(1)
  })
})
