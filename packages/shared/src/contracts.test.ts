import { describe, expect, it } from "vitest"
import { domainDistillResultSchema, knowledgeCardSchema, pageInputSchema } from "./index"

describe("shared contracts", () => {
  it("requires at least one skill mutation and rejects card output", () => {
    expect(domainDistillResultSchema.safeParse({ skillOperations: [] }).success).toBe(false)
    expect(() =>
      domainDistillResultSchema.parse({ cards: [], skillOperations: [] }),
    ).toThrow()
  })

  it("rejects unchanged domain skill operations", () => {
    expect(
      domainDistillResultSchema.safeParse({
        skillOperations: [
          {
            operation: "unchanged",
            skillId: "existing-skill-id",
            changeSummary: "Source is unrelated",
          },
        ],
      }).success,
    ).toBe(false)
  })

  it("rejects a page without readable content", () => {
    expect(
      pageInputSchema.safeParse({ title: "Empty", url: "https://example.com", content: "  " })
        .success,
    ).toBe(false)
  })

  it("accepts a structured knowledge card", () => {
    const parsed = knowledgeCardSchema.parse({
      title: "A useful idea",
      summary: "A concise explanation.",
      keyPoints: ["First point"],
      tags: ["example"],
      sourceContext: "Example section",
    })
    expect(parsed.keyPoints).toHaveLength(1)
  })

  it("requires complete files for domain skill updates", () => {
    const result = domainDistillResultSchema.safeParse({
      skillOperations: [
        {
          operation: "update",
          skillId: "id",
          slug: "topic",
          name: "Topic",
          summary: "Summary",
          changeSummary: "updated",
        },
      ],
    })
    expect(result.success).toBe(false)
  })

  it("accepts an update that inherits existing skill metadata", () => {
    const result = domainDistillResultSchema.safeParse({
      skillOperations: [
        {
          operation: "update",
          skillId: "existing-skill-id",
          slug: "topic",
          files: { "SKILL.md": "# Updated topic\n" },
          changeSummary: "Added new knowledge",
        },
      ],
    })

    expect(result.success).toBe(true)
  })

  it("accepts an update without a redundant slug when skillId identifies the existing skill", () => {
    const result = domainDistillResultSchema.safeParse({
      skillOperations: [
        {
          operation: "update",
          skillId: "existing-skill-id",
          files: { "SKILL.md": "# Updated topic\n" },
          changeSummary: "Added new knowledge",
        },
      ],
    })
    expect(result.success).toBe(true)
  })

  it("still requires a slug when creating a new skill", () => {
    const result = domainDistillResultSchema.safeParse({
      skillOperations: [
        {
          operation: "create",
          name: "Topic",
          summary: "Topic knowledge",
          files: { "SKILL.md": "# Topic\n" },
          changeSummary: "Created topic",
        },
      ],
    })
    expect(result.success).toBe(false)
  })

  it("accepts a valid skill operation", () => {
    const result = domainDistillResultSchema.safeParse({
      skillOperations: [
        {
          operation: "create",
          slug: "focused-skill",
          name: "Focused skill",
          summary: "Knowledge requested directly by the user",
          files: { "SKILL.md": "# Focused skill\n" },
          changeSummary: "Created focused skill",
        },
      ],
    })
    expect(result.success).toBe(true)
  })
})
