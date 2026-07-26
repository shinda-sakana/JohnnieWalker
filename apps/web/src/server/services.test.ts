import { afterEach, describe, expect, it, vi } from "vitest"
import { createDatabase } from "@browser-distill/db"
import { createServices, type ModelGateway } from "./services"

const model: ModelGateway = {
  async embedMany() {
    return []
  },
  async distill() {
    return {
      skillOperations: [
        {
          operation: "create",
          slug: "test-knowledge",
          name: "Test knowledge",
          summary: "Test domain knowledge",
          files: { "SKILL.md": "# Test knowledge\n" },
          changeSummary: "Created from test",
        },
      ],
    }
  },
  async reviewPreference() {
    return { operation: "unchanged" as const, rationale: "Existing guidance covers it" }
  },
}

describe("business services", () => {
  const databases: ReturnType<typeof createDatabase>[] = []
  afterEach(() => databases.splice(0).forEach(db => db.close()))
  const setup = () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    return { db, services: createServices(db, model, { materialize: async () => "test-path" }) }
  }

  it("completes the legacy job with no cards for skill-only distillation", async () => {
    const { db, services } = setup()
    const completeJob = vi.spyOn(db, "completeJob")
    const result = await services.distillPage({
      title: "Page",
      url: "https://example.com",
      content: "A sufficiently long readable page body.",
    })
    expect(result).not.toHaveProperty("cards")
    expect(completeJob).toHaveBeenCalledWith(expect.any(String), [])
    expect(db.listCards()).toEqual([])
    expect(db.listKnowledgeSkillQueue()).toEqual([
      expect.objectContaining({
        operation: "upsert",
        targetVersionId: result.domainSkillChanges[0].versionId,
      }),
    ])
  })

  it("notifies the runtime only after a Skill mutation commits", async () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    const onSkillCommitted = vi.fn()
    const services = createServices(db, model, {
      materialize: async () => "test-path",
      onSkillCommitted,
    })
    await services.distillPage({
      title: "Page",
      url: "https://example.com/hook",
      content: "A sufficiently long readable page body.",
    })
    expect(db.listKnowledgeSkillQueue()).toHaveLength(1)
    expect(onSkillCommitted).toHaveBeenCalledOnce()
  })

  it("skips preference review when the distillation requirement is absent", async () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    const reviewPreference = vi.fn(model.reviewPreference)
    const services = createServices(
      db,
      { ...model, reviewPreference },
      { materialize: async () => "test" },
    )
    const result = await services.distillPage({
      title: "Page",
      url: "https://example.com",
      content: "A sufficiently long readable page body.",
    })
    expect(result.preferenceReview.status).toBe("skipped")
    expect(reviewPreference).not.toHaveBeenCalled()
  })

  it("limits page distillation to selected preferences while review sees all enabled Skills", async () => {
    const { db } = setup()
    const selected = db.createSkill("Selected preference", "SELECTED-PREFERENCE-CONTENT")
    db.createSkill("Other preference", "OTHER-PREFERENCE-CONTENT")
    const disabled = db.createSkill("Disabled preference", "DISABLED-PREFERENCE-CONTENT", false)
    const distill = vi.fn(model.distill)
    const reviewPreference = vi.fn(model.reviewPreference)
    const services = createServices(
      db,
      { ...model, distill, reviewPreference },
      { materialize: async () => "test" },
    )

    await services.distillPage({
      title: "Docs",
      url: "https://example.com/preferences",
      content: "A sufficiently long readable page body.",
      distillRequirement: "Prefer operational boundaries",
      selectedPreferenceSkillIds: [selected.id, disabled.id, "missing"],
    })

    const pagePrompt = distill.mock.calls[0][0]
    expect(pagePrompt).toContain("SELECTED-PREFERENCE-CONTENT")
    expect(pagePrompt).not.toContain("OTHER-PREFERENCE-CONTENT")
    expect(pagePrompt).not.toContain("DISABLED-PREFERENCE-CONTENT")
    const reviewPrompt = reviewPreference.mock.calls[0][0]
    expect(reviewPrompt).toContain("SELECTED-PREFERENCE-CONTENT")
    expect(reviewPrompt).toContain("OTHER-PREFERENCE-CONTENT")
    expect(reviewPrompt).not.toContain("DISABLED-PREFERENCE-CONTENT")
    expect(reviewPrompt).toContain(`# Skills selected for this distillation`)
    expect(reviewPrompt).toContain(selected.id)
  })

  it("does not expose any preference Skill when selection is omitted", async () => {
    const { db } = setup()
    db.createSkill("Unselected preference", "UNSELECTED-PREFERENCE-CONTENT")
    const distill = vi.fn(model.distill)
    const services = createServices(
      db,
      { ...model, distill },
      { materialize: async () => "test" },
    )

    await services.distillPage({
      title: "Docs",
      url: "https://example.com/no-preferences",
      content: "A sufficiently long readable page body.",
    })

    expect(distill.mock.calls[0][0]).not.toContain("UNSELECTED-PREFERENCE-CONTENT")
  })

  it("creates a page-type preference Skill from a trusted requirement", async () => {
    const { db } = setup()
    const reviewPreference = vi.fn(async (prompt: string) => {
      expect(prompt).toContain("technical-docs")
      expect(prompt).toContain("article")
      expect(prompt).toContain("example.com")
      expect(prompt).toContain("优先提取失败边界")
      return {
        operation: "create" as const,
        name: "技术文档偏好",
        content: "Scope: technical-docs/article\nDomains: example.com\n优先提取失败边界",
        rationale: "新增可复用偏好",
      }
    })
    const services = createServices(
      db,
      { ...model, reviewPreference },
      { materialize: async () => "test" },
    )
    const result = await services.distillPage({
      title: "Docs",
      url: "https://docs.example.com/guide",
      content: "A sufficiently long readable page body.",
      distillRequirement: "优先提取失败边界",
      classification: { kind: "technical-docs", family: "article", confidence: 0.9 },
    })
    expect(result.preferenceReview.status).toBe("created")
    expect(db.listSkills()[0].name).toBe("技术文档偏好")
  })

  it("updates an existing preference Skill and suppresses identical versions", async () => {
    const { db } = setup()
    const existing = db.createSkill("技术文档偏好", "优先提取实现细节", true)
    const content = "优先提取实现细节与失败边界"
    let distillCount = 0
    const distill = async () => {
      distillCount++
      return {
        skillOperations: [
          {
            operation: "create" as const,
            slug: `preference-source-${distillCount}`,
            name: `Preference source ${distillCount}`,
            summary: "Knowledge used to exercise request-time preference review",
            files: { "SKILL.md": `# Preference source ${distillCount}\n` },
            changeSummary: "Created source knowledge",
          },
        ],
      }
    }
    const reviewPreference = vi.fn(async (prompt: string) => {
      expect(prompt).toContain(existing.id)
      return {
        operation: "update" as const,
        skillId: existing.id,
        content,
        rationale: "补充失败边界",
      }
    })
    const services = createServices(
      db,
      { ...model, distill, reviewPreference },
      { materialize: async () => "test" },
    )
    const input = {
      title: "Docs",
      url: "https://docs.example.com/guide",
      content: "A sufficiently long readable page body.",
      distillRequirement: "优先提取失败边界",
      classification: { kind: "technical-docs", family: "article", confidence: 0.9 },
    }
    expect((await services.distillPage(input)).preferenceReview.status).toBe("updated")
    expect(db.listSkills()[0].versions).toHaveLength(2)
    expect((await services.distillPage(input)).preferenceReview.status).toBe("unchanged")
    expect(db.listSkills()[0].versions).toHaveLength(2)
  })

  it("keeps primary distillation successful when preference review fails", async () => {
    const { db } = setup()
    const services = createServices(
      db,
      {
        ...model,
        async reviewPreference() {
          throw new Error("preference unavailable")
        },
      },
      { materialize: async () => "test" },
    )
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const result = await services.distillPage({
      title: "Docs",
      url: "https://example.com/guide",
      content: "A sufficiently long readable page body.",
      distillRequirement: "优先提取失败边界",
    })
    expect(result.domainSkillChanges).toHaveLength(1)
    expect(result.preferenceReview).toMatchObject({
      status: "failed",
      error: "preference unavailable",
    })
    expect(db.getDomainSkill("example.com", "test-knowledge")).toBeDefined()
    report.mockRestore()
  })

  it("creates and then updates a domain knowledge skill", async () => {
    const { db } = setup()
    let pass = 0
    const domainModel: ModelGateway = {
      ...model,
      async distill() {
        pass++
        return {
          skillOperations: [
            pass === 1
              ? {
                  operation: "create" as const,
                  slug: "databases",
                  name: "Databases",
                  summary: "Database knowledge",
                  files: { "SKILL.md": "# Databases\n" },
                  changeSummary: "Created",
                }
              : {
                  operation: "update" as const,
                  skillId: db.getDomainSkill("example.com", "databases")!.id,
                  slug: "databases",
                  name: "Databases",
                  summary: "Database knowledge",
                  files: { "SKILL.md": "# Databases\n\nIndexes.\n" },
                  changeSummary: "Added indexes",
                },
          ],
        }
      },
    }
    const services = createServices(db, domainModel, { materialize: async () => "test-path" })
    await services.distillPage({
      title: "One",
      url: "https://docs.example.com/one",
      content: "A sufficiently long readable page body.",
    })
    const result = await services.distillPage({
      title: "Two",
      url: "https://blog.example.com/two",
      content: "Another sufficiently long readable page body.",
    })
    expect(db.getDomainSkill("example.com", "databases")?.versions).toHaveLength(2)
    expect(result.domainSkillChanges[0].diff.some(part => part.type === "added")).toBe(true)
  })

  it("supplies only normalized current-domain skills to distillation", async () => {
    const { db } = setup()
    const sameRoot = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "same-root",
      name: "Same root",
      summary: "Visible to example.com subdomains",
      files: { "SKILL.md": "# Same root\n" },
      sourceUrl: "https://www.example.com/source",
      changeSummary: "Created",
    })
    db.applyDomainSkillVersion({
      domain: "other.test",
      slug: "other-root",
      name: "Other root",
      summary: "Must remain isolated",
      files: { "SKILL.md": "# Other root\n" },
      sourceUrl: "https://other.test/source",
      changeSummary: "Created",
    })
    const distill = vi.fn(
      async (
        prompt: string,
        constraints?: { allowedSkillIds: string[]; domain?: string },
      ) => {
      expect(prompt).toContain("Same root")
      expect(prompt).not.toContain("Other root")
      expect(constraints).toEqual({
        allowedSkillIds: [sameRoot.skill.id],
        domain: "example.com",
      })
      return {
        skillOperations: [
          {
            operation: "create" as const,
            slug: "new-topic",
            name: "New topic",
            summary: "New durable topic",
            files: { "SKILL.md": "# New topic\n" },
            changeSummary: "Created new topic",
          },
        ],
      }
      },
    )
    const services = createServices(db, { ...model, distill }, { materialize: async () => "test" })

    await services.distillPage({
      title: "Subdomain page",
      url: "https://docs.example.com/page",
      content: "A sufficiently long readable page body.",
    })
    expect(distill).toHaveBeenCalledOnce()
  })

  it("rejects an update targeting a skill from another normalized root domain", async () => {
    const { db } = setup()
    const foreign = db.applyDomainSkillVersion({
      domain: "other.test",
      slug: "foreign",
      name: "Foreign",
      summary: "Foreign domain knowledge",
      files: { "SKILL.md": "# Foreign\n" },
      sourceUrl: "https://other.test/source",
      changeSummary: "Created",
    }).skill
    const services = createServices(
      db,
      {
        ...model,
        async distill() {
          return {
            skillOperations: [
              {
                operation: "update" as const,
                skillId: foreign.id,
                files: { "SKILL.md": "# Cross-domain overwrite\n" },
                changeSummary: "Invalid cross-domain update",
              },
            ],
          }
        },
      },
      { materialize: async () => "test" },
    )

    await expect(
      services.distillPage({
        title: "Current domain page",
        url: "https://docs.example.com/page",
        content: "A sufficiently long readable page body.",
      }),
    ).rejects.toThrow("Domain skill mutation target is invalid")
    expect(db.getDomainSkillById(foreign.id)?.currentVersion.files["SKILL.md"]).toBe("# Foreign\n")
  })

  it("inherits name and summary when an update omits unchanged metadata", async () => {
    const { db } = setup()
    const existing = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "databases",
      name: "Databases",
      summary: "Stable summary",
      files: { "SKILL.md": "# Databases\n" },
      sourceUrl: "https://example.com/one",
      changeSummary: "Created",
    }).skill
    const updateModel: ModelGateway = {
      ...model,
      async distill() {
        return {
          skillOperations: [
            {
              operation: "update" as const,
              skillId: existing.id,
              slug: existing.slug,
              files: { "SKILL.md": "# Databases\n\nNew detail.\n" },
              changeSummary: "Added detail",
            },
          ],
        }
      },
    }
    const services = createServices(db, updateModel, { materialize: async () => "test-path" })

    await services.distillPage({
      title: "Update",
      url: "https://example.com/update",
      content: "A sufficiently long readable page body.",
    })

    const updated = db.getDomainSkill("example.com", "databases")!
    expect(updated.name).toBe("Databases")
    expect(updated.summary).toBe("Stable summary")
  })

  it("completes successfully when a focused distillation updates skills without cards", async () => {
    const { db } = setup()
    const skillOnlyModel: ModelGateway = {
      ...model,
      async distill() {
        return {
          skillOperations: [
            {
              operation: "create" as const,
              slug: "skill-only",
              name: "Skill only",
              summary: "A focused skill update",
              files: { "SKILL.md": "# Skill only\n" },
              changeSummary: "Created without cards",
            },
          ],
        }
      },
    }
    const services = createServices(db, skillOnlyModel, { materialize: async () => "test-path" })
    const result = await services.distillPage({
      title: "Focused update",
      url: "https://example.com/focused",
      content: "A sufficiently long readable page body for a focused update.",
    })
    expect(result).not.toHaveProperty("cards")
    expect(result.domainSkillChanges).toHaveLength(1)
    expect(db.listCards()).toEqual([])
  })

  it("keeps the committed job, skill, and queue successful when materialization fails", async () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    const completeJob = vi.spyOn(db, "completeJob")
    const failJob = vi.spyOn(db, "failJob")
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const services = createServices(db, model, {
      materialize: async () => {
        throw new Error("disk unavailable")
      },
    })

    const result = await services.distillPage({
      title: "Page",
      url: "https://example.com/materialize",
      content: "A sufficiently long readable page body.",
    })

    expect(result.domainSkillChanges).toHaveLength(1)
    expect(completeJob).toHaveBeenCalledWith(expect.any(String), [])
    expect(failJob).not.toHaveBeenCalled()
    const jobId = completeJob.mock.calls[0][0]
    expect(
      (db as any).sqlite.prepare("SELECT status,error FROM jobs WHERE id=?").get(jobId),
    ).toEqual({ status: "succeeded", error: null })
    expect(db.getDomainSkill("example.com", "test-knowledge")).toBeDefined()
    expect(db.listKnowledgeSkillQueue()).toEqual([
      expect.objectContaining({ operation: "upsert", status: "pending" }),
    ])
    expect(report).toHaveBeenCalledWith(
      "Failed to materialize committed domain skill",
      expect.any(Error),
    )
    report.mockRestore()
  })

  it("rejects cyclic skill references before committing the skill and queue", async () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    const cyclicModel: ModelGateway = {
      ...model,
      async distill() {
        return {
          skillOperations: [
            {
              operation: "create" as const,
              slug: "cyclic",
              name: "Cyclic",
              summary: "Cyclic references",
              files: {
                "SKILL.md": "# Cyclic\n\n```distill:ref\na.md\n```\n",
                "a.md": "```distill:ref\nb.md\n```\n",
                "b.md": "```distill:ref\na.md\n```\n",
              },
              changeSummary: "cyclic",
            },
          ],
        }
      },
    }
    const services = createServices(db, cyclicModel, { materialize: async () => "test-path" })

    await expect(
      services.distillPage({
        title: "Page",
        url: "https://example.com/cyclic",
        content: "A sufficiently long readable page body.",
      }),
    ).rejects.toThrow("Reference cycle detected")
    expect(db.getDomainSkill("example.com", "cyclic")).toBeUndefined()
    expect(db.listKnowledgeSkillQueue()).toEqual([])
  })

  it("keeps a committed job successful when audit recording fails", async () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    const completeJob = vi.spyOn(db, "completeJob")
    vi.spyOn(db, "recordDomainDistillRun").mockImplementation(() => {
      throw new Error("audit unavailable")
    })
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const services = createServices(db, model, { materialize: async () => "test-path" })

    await expect(
      services.distillPage({
        title: "Page",
        url: "https://example.com/audit",
        content: "A sufficiently long readable page body.",
      }),
    ).resolves.toMatchObject({ domainSkillChanges: [expect.any(Object)] })
    const jobId = completeJob.mock.calls[0][0]
    expect(
      (db as any).sqlite.prepare("SELECT status,error FROM jobs WHERE id=?").get(jobId),
    ).toEqual({ status: "succeeded", error: null })
    expect(db.getDomainSkill("example.com", "test-knowledge")).toBeDefined()
    expect(db.listKnowledgeSkillQueue()).toHaveLength(1)
    expect(report).toHaveBeenCalledWith(
      "Failed to record committed domain skill distillation",
      expect.any(Error),
    )
    report.mockRestore()
  })
})
