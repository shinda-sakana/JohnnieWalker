import { afterEach, describe, expect, it, vi } from "vitest"
import { createDatabase, type DistillDatabase } from "@browser-distill/db"
import type { CompletionRequest } from "@browser-distill/shared"
import {
  createCompletionService,
  type CompletionSkillToolbox,
} from "./completion-service"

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
const candidates = ["甲", "乙", "丙", "丁", "戊"].map(suffix =>
  `团队应先确认关键假设和验收边界，再安排覆盖主要路径的回归测试，同时记录风险、负责人和明确完成时间。${suffix}`,
)

describe("completion service", () => {
  let db: DistillDatabase
  afterEach(() => db?.close())

  it("lets the model discover all current Skills and tracks exact files it reads", async () => {
    db = createDatabase(":memory:")
    const first = db.applyDomainSkillVersion({
      domain: "first.example",
      slug: "verification",
      name: "Verification",
      summary: "Project verification",
      files: {
        "SKILL.md": "# Verification\n\nRead the regression reference.",
        "references/regression.md": "Database verification guidance",
      },
      sourceUrl: "https://first.example",
      changeSummary: "create",
    })
    const second = db.applyDomainSkillVersion({
      domain: "second.example",
      slug: "risks",
      name: "Risk tracking",
      summary: "Project risks",
      files: { "SKILL.md": "# Risks\n\nTrack risks and owners." },
      sourceUrl: "https://second.example",
      changeSummary: "create",
    })
    const retrievalTerms = vi.fn(async () => ["verification"])
    const embedMany = vi.fn(async () => [[1, 0]])
    let toolbox: CompletionSkillToolbox | undefined
    const service = createCompletionService({
      db,
      model: {
        retrievalTerms,
        embedMany,
        complete: async (_prompt, suppliedToolbox) => {
          toolbox = suppliedToolbox
          expect(suppliedToolbox.listKnowledgeSkills()).toEqual([
            {
              id: first.skill.id,
              name: "Verification",
              domain: "first.example",
              summary: "Project verification",
              currentVersionId: first.version!.id,
            },
            {
              id: second.skill.id,
              name: "Risk tracking",
              domain: "second.example",
              summary: "Project risks",
              currentVersionId: second.version!.id,
            },
          ])
          expect(suppliedToolbox.listKnowledgeSkills()[0]).not.toHaveProperty("files")
          expect(
            suppliedToolbox.readKnowledgeSkillFile({
              skillId: first.skill.id,
              path: "SKILL.md",
            }),
          ).toMatchObject({
            ok: true,
            skillId: first.skill.id,
            skillVersionId: first.version!.id,
            path: "SKILL.md",
            content: expect.stringContaining("Verification"),
          })
          suppliedToolbox.readKnowledgeSkillFile({ skillId: first.skill.id, path: "SKILL.md" })
          expect(
            suppliedToolbox.readKnowledgeSkillFile({
              skillId: first.skill.id,
              path: "../secret",
            }),
          ).toEqual({ ok: false, error: "Knowledge Skill file not found" })
          return { candidates }
        },
      },
    })

    const response = await service.complete(request)

    expect(toolbox).toBeDefined()
    expect(retrievalTerms).not.toHaveBeenCalled()
    expect(embedMany).not.toHaveBeenCalled()
    expect(response).toMatchObject({
      knowledgeUsed: true,
      anchorFingerprint: "editor:1",
      revision: 3,
      sources: [
        {
          skillId: first.skill.id,
          skillVersionId: first.version!.id,
          path: "SKILL.md",
        },
      ],
    })
  })

  it("generates without knowledge provenance when the model reads no Skill", async () => {
    db = createDatabase(":memory:")
    const service = createCompletionService({
      db,
      model: {
        complete: async prompt => {
          expect(prompt).not.toContain("<knowledge>")
          return { candidates }
        },
      },
    })

    const response = await service.complete(request)

    expect(response.knowledgeUsed).toBe(false)
    expect(response.sources).toEqual([])
    expect(response.candidates).toEqual(candidates)
  })
})
