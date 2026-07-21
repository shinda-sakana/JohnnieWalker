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
  async review() {
    return {
      skillName: "Personal interests",
      content: "Prefer practical testing details",
      rationale: "User liked testing",
    }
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

  it("skips review without feedback and versions a skill after feedback", async () => {
    const { db, services } = setup()
    expect((await services.runReview("manual")).status).toBe("skipped")
    const job = db.createJob({
      title: "Page",
      url: "https://example.com",
      content: "A sufficiently long readable page body.",
    })
    const [card] = db.completeJob(job.id, [
      { title: "Test card", summary: "Useful summary", keyPoints: ["Key point"], tags: ["test"] },
    ])
    db.updateFeedback(card.id, { preference: "like" })
    expect((await services.runReview("manual")).status).toBe("succeeded")
    expect(db.listSkills()[0].versions[0].content).toContain("testing")
  })

  it("reviews only likes and dislikes with every enabled preference skill", async () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    db.createSkill("Concise", "Prefer concise explanations", true)
    db.createSkill("Examples", "Prefer practical examples", true)
    db.createSkill("Disabled", "Do not include this", false)
    const job = db.createJob({
      title: "Feedback",
      url: "https://example.com/review",
      content: "A sufficiently long feedback fixture body.",
    })
    const [card] = db.completeJob(job.id, [
      { title: "Testing", summary: "Summary", keyPoints: ["Point"], tags: [] },
    ])
    db.updateFeedback(card.id, { favorite: true })
    db.updateFeedback(card.id, { preference: "like" })
    const review = vi.fn(async (prompt: string) => {
      expect(prompt).toContain("Prefer concise explanations")
      expect(prompt).toContain("Prefer practical examples")
      expect(prompt).not.toContain("Do not include this")
      expect(prompt).toContain("like: Testing")
      expect(prompt).not.toContain("favorite: Testing")
      return {
        skillName: "Examples",
        content: "Prefer examples with concrete outcomes",
        rationale: "Updated from explicit likes",
      }
    })
    const services = createServices(db, { ...model, review }, { materialize: async () => "test" })

    expect((await services.runReview("manual")).status).toBe("succeeded")
    expect(review).toHaveBeenCalledOnce()
    expect(db.listSkills().find(skill => skill.name === "Examples")?.versions).toHaveLength(2)
    expect(db.listSkills().find(skill => skill.name === "Concise")?.versions).toHaveLength(1)
  })

  it("consumes favorite-only feedback without training preferences repeatedly", async () => {
    const { db } = setup()
    const job = db.createJob({
      title: "Favorite",
      url: "https://example.com/favorite",
      content: "A sufficiently long readable page body.",
    })
    const [card] = db.completeJob(job.id, [
      { title: "Favorite card", summary: "Summary", keyPoints: ["Point"], tags: [] },
    ])
    db.updateFeedback(card.id, { favorite: true })
    const review = vi.fn(model.review)
    const services = createServices(db, { ...model, review }, { materialize: async () => "test" })

    expect(await services.runReview("manual")).toMatchObject({
      status: "skipped",
      reason: "No new preference feedback",
    })
    expect(await services.runReview("manual")).toMatchObject({
      status: "skipped",
      reason: "No new feedback",
    })
    expect(review).not.toHaveBeenCalled()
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
    db.applyDomainSkillVersion({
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
    const distill = vi.fn(async (prompt: string) => {
      expect(prompt).toContain("Same root")
      expect(prompt).not.toContain("Other root")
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
    })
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
