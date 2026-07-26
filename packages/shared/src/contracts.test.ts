import { describe, expect, it } from "vitest"
import {
  domainDistillResultSchema,
  feedbackPatchSchema,
  knowledgeCardSchema,
  pageInputSchema,
  preferenceReviewResultSchema,
} from "./index"

describe("shared contracts", () => {
  it("requires at least one skill mutation and rejects card output", () => {
    expect(domainDistillResultSchema.safeParse({ skillOperations: [] }).success).toBe(false)
    expect(() => domainDistillResultSchema.parse({ cards: [], skillOperations: [] })).toThrow()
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
    expect(parsed).not.toHaveProperty("preference")
  })

  it("keeps card feedback favorite-only", () => {
    expect(feedbackPatchSchema.parse({ favorite: true })).toEqual({ favorite: true })
    expect(feedbackPatchSchema.safeParse({ preference: "like" }).success).toBe(false)
  })

  it("accepts page classification for preference learning", () => {
    const page = pageInputSchema.parse({
      title: "Docs",
      url: "https://docs.example.com/guide",
      content: "Readable technical documentation content",
      classification: { kind: "technical-docs", family: "article", confidence: 0.91 },
    })
    expect(page.classification).toEqual({
      kind: "technical-docs",
      family: "article",
      confidence: 0.91,
    })
  })

  it("defaults manual preference selection to empty and deduplicates IDs", () => {
    const base = {
      title: "Docs",
      url: "https://docs.example.com/guide",
      content: "Readable technical documentation content",
    }
    expect(pageInputSchema.parse(base).selectedPreferenceSkillIds).toEqual([])
    expect(
      pageInputSchema.parse({
        ...base,
        selectedPreferenceSkillIds: ["skill-2", "skill-1", "skill-2"],
      }).selectedPreferenceSkillIds,
    ).toEqual(["skill-2", "skill-1"])
  })

  it("rejects malformed or oversized manual preference selections", () => {
    const base = {
      title: "Docs",
      url: "https://docs.example.com/guide",
      content: "Readable technical documentation content",
    }
    expect(
      pageInputSchema.safeParse({ ...base, selectedPreferenceSkillIds: [""] }).success,
    ).toBe(false)
    expect(
      pageInputSchema.safeParse({
        ...base,
        selectedPreferenceSkillIds: Array.from({ length: 51 }, (_, index) => `skill-${index}`),
      }).success,
    ).toBe(false)
  })

  it("validates create, update, and unchanged preference decisions", () => {
    expect(
      preferenceReviewResultSchema.parse({
        operation: "create",
        name: "技术文档偏好",
        content: "优先关注实现限制",
        rationale: "新增技术文档偏好",
      }).operation,
    ).toBe("create")
    expect(
      preferenceReviewResultSchema.parse({
        operation: "update",
        skillId: "skill-1",
        content: "优先关注实现限制与边界条件",
        rationale: "补充证据要求",
      }).operation,
    ).toBe("update")
    expect(
      preferenceReviewResultSchema.parse({
        operation: "unchanged",
        rationale: "现有偏好已覆盖",
      }).operation,
    ).toBe("unchanged")
    expect(
      preferenceReviewResultSchema.safeParse({ operation: "update", content: "x", rationale: "x" })
        .success,
    ).toBe(false)
    expect(
      preferenceReviewResultSchema.safeParse({ operation: "create", content: "x", rationale: "x" })
        .success,
    ).toBe(false)
    expect(preferenceReviewResultSchema.safeParse({ operation: "unchanged" }).success).toBe(false)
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
