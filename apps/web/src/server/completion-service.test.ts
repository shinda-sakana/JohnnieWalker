import { afterEach, describe, expect, it, vi } from "vitest"
import { createDatabase, type DistillDatabase } from "@browser-distill/db"
import type { CompletionRequest } from "@browser-distill/shared"
import { createCompletionService } from "./completion-service"

const request: CompletionRequest = {
  pageUrl: "https://docs.example/current",
  pageTitle: "Current document",
  before: "项目进入验证阶段，需要安排后续工作。",
  after: "",
  blocks: ["项目进入验证阶段，需要安排后续工作。"],
  committedText: "",
  anchorFingerprint: "editor:1",
  revision: 3,
}
const candidates = ["甲", "乙", "丙", "丁", "戊"].map(
  suffix =>
    `团队应先确认关键假设和验收边界，再安排覆盖主要路径的回归测试，同时记录风险、负责人和明确的完成时间。${suffix}`,
)

describe("completion service", () => {
  let db: DistillDatabase
  afterEach(() => db?.close())

  it("retrieves matching current Skills across domains with keyword fallback", async () => {
    db = createDatabase(":memory:")
    const first = db.applyDomainSkillVersion({
      domain: "first.example",
      slug: "verification",
      name: "Verification",
      summary: "Project verification",
      files: { "SKILL.md": "# 验证\n\n项目验证需要回归测试和明确验收边界。" },
      sourceUrl: "https://first.example",
      changeSummary: "create",
    })
    const second = db.applyDomainSkillVersion({
      domain: "second.example",
      slug: "risks",
      name: "Risk tracking",
      summary: "Project risks",
      files: { "SKILL.md": "# 风险\n\n项目验证期间记录风险、负责人和完成时间。" },
      sourceUrl: "https://second.example",
      changeSummary: "create",
    })
    let prompt = ""
    const service = createCompletionService({
      db,
      model: {
        retrievalTerms: async () => ["项目验证"],
        complete: async value => {
          prompt = value
          return { candidates }
        },
      },
    })

    const response = await service.complete(request)

    expect(response.knowledgeUsed).toBe(true)
    expect(new Set(response.sources.map(source => source.skillId))).toEqual(
      new Set([first.skill.id, second.skill.id]),
    )
    expect(prompt).toContain("回归测试")
    expect(prompt).toContain("记录风险")
    expect(response).toMatchObject({ anchorFingerprint: "editor:1", revision: 3 })
  })

  it("generates from caret context when no Skill matches", async () => {
    db = createDatabase(":memory:")
    const complete = vi.fn(async () => ({ candidates }))
    const service = createCompletionService({
      db,
      model: {
        retrievalTerms: async () => ["unmatched"],
        complete,
      },
    })

    const response = await service.complete(request)

    expect(response.knowledgeUsed).toBe(false)
    expect(response.sources).toEqual([])
    expect(response.candidates).toEqual(candidates)
  })

  it("retrieves all-domain Skill chunks through the configured vector index", async () => {
    db = createDatabase(":memory:")
    const applied = db.applyDomainSkillVersion({
      domain: "vector.example",
      slug: "verification",
      name: "Verification",
      summary: "Project verification",
      files: { "SKILL.md": "# 验证\n\n项目验证需要回归测试。" },
      sourceUrl: "https://vector.example",
      changeSummary: "create",
    })
    db.knowledgeRetriever.indexSkill(applied.version!, {
      model: "embedding-test",
      vectors: [
        [1, 0],
        [1, 0],
      ],
    })
    const service = createCompletionService({
      db,
      model: {
        embeddingModel: "embedding-test",
        embedMany: async () => [[1, 0]],
        complete: async () => ({ candidates }),
      },
    })

    const response = await service.complete(request)

    expect(response.knowledgeUsed).toBe(true)
    expect(response.sources[0]).toMatchObject({
      skillId: applied.skill.id,
      skillVersionId: applied.version!.id,
    })
  })
})
