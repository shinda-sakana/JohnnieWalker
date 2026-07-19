import { afterEach, describe, expect, it, vi } from "vitest"
import { createDatabase, type DistillDatabase } from "@browser-distill/db"
import { createCardWorker } from "./card-worker"

const databases: DistillDatabase[] = []
function setup() {
  const db = createDatabase(":memory:")
  databases.push(db)
  db.createSkill("Tone", "Prefer terse cards", true)
  const applied = db.applyDomainSkillVersion({
    domain: "example.com",
    slug: "db",
    name: "DB",
    summary: "DB",
    files: { "SKILL.md": "# Persisted fact" },
    sourceUrl: "https://example.com",
    changeSummary: "create",
  })
  return { db, skill: applied.skill, version: applied.version! }
}
afterEach(() => {
  while (databases.length) databases.pop()!.close()
})

describe("card worker", () => {
  it("leases a persisted skill version and creates an indexed card atomically", async () => {
    const { db, skill, version } = setup()
    const reconcile = vi.fn(async (prompt: string) => {
      expect(prompt).toContain(version.id)
      expect(prompt).toContain("# Persisted fact")
      expect(prompt).toContain("Prefer terse cards")
      return {
        decisions: [
          {
            operation: "create" as const,
            card: {
              title: "SQLite",
              summary: "Embedded DB",
              keyPoints: ["Transactional"],
              tags: ["db"],
            },
            changeReason: "new knowledge",
            supportingSkills: [{ skillId: skill.id, skillVersionId: version.id }],
          },
        ],
      }
    })
    const worker = createCardWorker({
      db,
      model: { reconcile, embedMany: vi.fn(async () => [[1, 0]]) },
      embeddingModel: "test",
      now: () => 100,
    })
    expect(await worker.runOne()).toBe(true)
    expect(db.listCards()).toMatchObject([{ title: "SQLite" }])
    expect(db.listKnowledgeSkillQueue()).toEqual([])
    expect(db.knowledgeRetriever.findSimilarCards([1, 0], { model: "test" })[0]?.cardId).toBe(
      db.listCards()[0].id,
    )
  })

  it("retries model failures with capped exponential delay and no abandonment", async () => {
    const { db } = setup()
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async () => {
          throw new Error("model down")
        }),
        embedMany: vi.fn(async () => [[1, 0]]),
      },
      embeddingModel: "test",
      now: () => 1_000,
      retryBaseMs: 100,
      retryMaxMs: 250,
    })
    expect(await worker.runOne()).toBe(true)
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({
      status: "retry_wait",
      attempts: 1,
      nextAttemptAt: 1_100,
      lastError: "model down",
    })
  })

  it("does not lose a newer generation enqueued while processing", async () => {
    const { db, skill } = setup()
    let changed = false
    const model = {
      reconcile: vi.fn(async () => {
        if (!changed)
          db.applyDomainSkillVersion({
            domain: skill.domain,
            slug: skill.slug,
            name: skill.name,
            summary: skill.summary,
            files: { "SKILL.md": "# Newer persisted fact" },
            sourceUrl: "https://example.com/2",
            changeSummary: "update",
          })
        changed = true
        return { decisions: [{ operation: "unchanged" as const, reason: "no card change" }] }
      }),
      embedMany: vi.fn(async (values: string[]) => values.map(() => [1, 0])),
    }
    const worker = createCardWorker({ db, model, embeddingModel: "test", now: () => 100 })
    expect(await worker.runOne()).toBe(true)
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({ status: "pending", generation: 2 })
    expect(await worker.runOne()).toBe(true)
    expect(model.reconcile).toHaveBeenCalledTimes(2)
    expect(db.listKnowledgeSkillQueue()).toEqual([])
  })

  it("wake is single-flight and drains the queue", async () => {
    const { db } = setup()
    db.applyDomainSkillVersion({
      domain: "other.example",
      slug: "x",
      name: "X",
      summary: "X",
      files: { "SKILL.md": "# X" },
      sourceUrl: "https://other.example",
      changeSummary: "create",
    })
    let active = 0,
      maximum = 0
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async () => {
          active++
          maximum = Math.max(maximum, active)
          await Promise.resolve()
          active--
          return { decisions: [{ operation: "unchanged" as const, reason: "none" }] }
        }),
        embedMany: vi.fn(async (values: string[]) => values.map(() => [1, 0])),
      },
      embeddingModel: "test",
    })
    worker.wake()
    worker.wake()
    worker.wake()
    await worker.stop()
    expect(maximum).toBe(1)
    expect(db.listKnowledgeSkillQueue()).toEqual([])
  })

  it("revises and archives cards while retaining user feedback", async () => {
    const { db, skill, version } = setup()
    let operation: "create" | "revise" | "archive" = "create"
    let cardId = ""
    const model = {
      reconcile: vi.fn(async () =>
        operation === "create"
          ? {
              decisions: [
                {
                  operation,
                  card: { title: "First", summary: "One", keyPoints: ["A"], tags: [] },
                  changeReason: "create",
                  supportingSkills: [{ skillId: skill.id, skillVersionId: version.id }],
                },
              ],
            }
          : operation === "revise"
            ? {
                decisions: [
                  {
                    operation,
                    cardId,
                    card: { title: "Second", summary: "Two", keyPoints: ["B"], tags: [] },
                    changeReason: "revise",
                    supportingSkills: [
                      {
                        skillId: skill.id,
                        skillVersionId: db.getDomainSkillById(skill.id)!.currentVersionId,
                      },
                    ],
                  },
                ],
              }
            : { decisions: [{ operation, cardId, reason: "obsolete" }] },
      ),
      embedMany: vi.fn(async (values: string[]) => values.map(() => [1, 0])),
    }
    const worker = createCardWorker({ db, model, embeddingModel: "test" })
    await worker.runOne()
    cardId = db.listCards()[0].id
    db.updateFeedback(cardId, { favorite: true, preference: "like" })
    operation = "revise"
    db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: skill.slug,
      name: skill.name,
      summary: skill.summary,
      files: { "SKILL.md": "# Persisted fact revised" },
      sourceUrl: "https://example.com/2",
      changeSummary: "revise",
    })
    await worker.runOne()
    expect(db.listCards()[0]).toMatchObject({ title: "Second", favorite: true, preference: "like" })
    operation = "archive"
    db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: skill.slug,
      name: skill.name,
      summary: skill.summary,
      files: { "SKILL.md": "# Persisted fact obsolete" },
      sourceUrl: "https://example.com/3",
      changeSummary: "obsolete",
    })
    await worker.runOne()
    expect(db.listCards()).toEqual([])
    expect(db.listCardVersions(cardId)).toHaveLength(2)
  })

  it("deleting one Skill keeps a card that still has another persisted Skill source", async () => {
    const { db, skill, version } = setup()
    const other = db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: "other",
      name: "Other",
      summary: "Other",
      files: { "SKILL.md": "# Other support" },
      sourceUrl: "https://example.com/o",
      changeSummary: "create",
    })
    let first = true
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async () => {
          if (!first) return { decisions: [{ operation: "unchanged" as const, reason: "none" }] }
          first = false
          return {
            decisions: [
              {
                operation: "create" as const,
                card: { title: "Shared", summary: "Shared", keyPoints: ["Fact"], tags: [] },
                changeReason: "shared",
                supportingSkills: [
                  { skillId: skill.id, skillVersionId: version.id },
                  { skillId: other.skill.id, skillVersionId: other.version!.id },
                ],
              },
            ],
          }
        }),
        embedMany: vi.fn(async (values: string[]) => values.map(() => [1, 0])),
      },
      embeddingModel: "test",
    })
    await worker.runOne()
    await worker.runOne()
    db.applyDomainSkillOperations(
      [{ operation: "delete", skillId: skill.id, changeSummary: "delete" }],
      { domain: skill.domain, sourceUrl: "https://example.com/delete" },
    )
    await worker.runOne()
    expect(db.listCards()).toMatchObject([{ title: "Shared" }])
  })
})
