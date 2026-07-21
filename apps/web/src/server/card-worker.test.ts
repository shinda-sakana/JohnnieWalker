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
  it("publishes only after a delete lease commits", async () => {
    const { db, skill } = setup()
    db.applyDomainSkillOperations(
      [{ operation: "delete", skillId: skill.id, changeSummary: "delete" }],
      { domain: skill.domain, sourceUrl: "https://example.com/delete" },
    )
    const onPublished = vi.fn()
    const worker = createCardWorker({
      db,
      model: { embedMany: vi.fn(), reconcile: vi.fn() },
      embeddingModel: "test",
      onPublished,
    })
    const commit = vi.spyOn(db, "commitDeletedSkillLease")
    await worker.runOne()
    expect(commit).toHaveReturnedWith(true)
    expect(onPublished).toHaveBeenCalledOnce()
  })

  it("does not publish when delete commit and retry both lose ownership", async () => {
    const { db, skill } = setup()
    db.applyDomainSkillOperations(
      [{ operation: "delete", skillId: skill.id, changeSummary: "delete" }],
      { domain: skill.domain, sourceUrl: "https://example.com/delete" },
    )
    vi.spyOn(db, "commitDeletedSkillLease").mockReturnValue(false)
    vi.spyOn(db, "retryKnowledgeSkillChange").mockReturnValue(false)
    const onPublished = vi.fn()
    const worker = createCardWorker({
      db,
      model: { embedMany: vi.fn(), reconcile: vi.fn() },
      embeddingModel: "test",
      onPublished,
    })
    await worker.runOne()
    expect(onPublished).not.toHaveBeenCalled()
  })

  it("publishes after persisted worker progress", async () => {
    const { db } = setup()
    const onPublished = vi.fn()
    const worker = createCardWorker({
      db,
      model: {
        embedMany: async values => values.map(() => [1, 0]),
        reconcile: async () => ({ decisions: [] }),
      },
      embeddingModel: "test",
      onPublished,
    })
    expect(await worker.runOne()).toBe(true)
    expect(onPublished).toHaveBeenCalledOnce()
  })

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

  it("uses model-generated keyword retrieval and creates a vectorless card without embeddings", async () => {
    const { db, skill, version } = setup()
    const embedMany = vi.fn(async () => {
      throw new Error("embedding should not run")
    })
    const retrievalTerms = vi.fn(async () => ["persisted", "fact"])
    const worker = createCardWorker({
      db,
      model: {
        embedMany,
        retrievalTerms,
        reconcile: vi.fn(async () => ({
          decisions: [
            {
              operation: "create" as const,
              card: { title: "Persisted fact", summary: "Fact", keyPoints: ["Kept"], tags: [] },
              changeReason: "new knowledge",
              supportingSkills: [{ skillId: skill.id, skillVersionId: version.id }],
            },
          ],
        })),
      },
    })

    await worker.runOne()
    expect(retrievalTerms).toHaveBeenCalledOnce()
    expect(embedMany).not.toHaveBeenCalled()
    expect(db.listCards()).toMatchObject([{ title: "Persisted fact" }])
    expect(db.listKnowledgeSkillQueue()).toEqual([])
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
    expect(db.knowledgeRetriever.findSimilarCards([1, 0], { model: "test" })).toHaveLength(0)
  })

  it("retries a hallucinated revise/archive target outside supplied candidates", async () => {
    const { db } = setup()
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async () => ({
          decisions: [
            { operation: "archive" as const, cardId: "missing-card", reason: "hallucinated" },
          ],
        })),
        embedMany: vi.fn(async (values: string[]) => values.map(() => [1, 0])),
      },
      embeddingModel: "test",
      now: () => 500,
    })
    await worker.runOne()
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({
      status: "retry_wait",
      lastError: "Card decision target was not supplied as a candidate",
    })
  })

  it.each(["missing", "extra"])("retries create with %s trigger provenance", async kind => {
    const { db, skill, version } = setup()
    const other = db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: `create-${kind}`,
      name: "Other",
      summary: "Other",
      files: { "SKILL.md": "# Other" },
      sourceUrl: "https://example.com/other",
      changeSummary: "other",
    })
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async prompt => {
          const triggerIsSkill = prompt.includes(`Skill ID: ${skill.id}`)
          const trigger = triggerIsSkill
            ? { skillId: skill.id, skillVersionId: version.id }
            : { skillId: other.skill.id, skillVersionId: other.version!.id }
          const nonTrigger = triggerIsSkill
            ? { skillId: other.skill.id, skillVersionId: other.version!.id }
            : { skillId: skill.id, skillVersionId: version.id }
          return {
            decisions: [
              {
                operation: "create" as const,
                card: { title: "Invalid", summary: "Invalid", keyPoints: ["Fact"], tags: [] },
                changeReason: "invalid",
                supportingSkills: kind === "missing" ? [nonTrigger] : [trigger, nonTrigger],
              },
            ],
          }
        }),
        embedMany: vi.fn(async (values: string[]) => values.map(() => [1, 0])),
      },
      embeddingModel: "test",
    })
    await worker.runOne()
    expect(db.listKnowledgeSkillQueue().find(task => task.status === "retry_wait")).toMatchObject({
      status: "retry_wait",
      lastError: "Create supportingSkills must equal the triggering Skill version",
    })
    expect(db.listCards()).toEqual([])
  })

  it("retries revise with an extra persisted source", async () => {
    const { db, skill, version } = setup()
    let other: ReturnType<typeof db.applyDomainSkillVersion>
    let phase = "create"
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async () =>
          phase === "create"
            ? {
                decisions: [
                  {
                    operation: "create" as const,
                    card: { title: "Single", summary: "Single", keyPoints: ["Fact"], tags: [] },
                    changeReason: "create",
                    supportingSkills: [{ skillId: skill.id, skillVersionId: version.id }],
                  },
                ],
              }
            : phase === "other"
              ? { decisions: [{ operation: "unchanged" as const, reason: "do not add source" }] }
              : {
                  decisions: [
                    {
                      operation: "revise" as const,
                      cardId: db.listCards()[0].id,
                      card: {
                        title: "Invalid revise",
                        summary: "Single",
                        keyPoints: ["Fact"],
                        tags: [],
                      },
                      changeReason: "invalid",
                      supportingSkills: [
                        {
                          skillId: skill.id,
                          skillVersionId: db.getDomainSkillById(skill.id)!.currentVersionId,
                        },
                        { skillId: other.skill.id, skillVersionId: other.version!.id },
                      ],
                    },
                  ],
                },
        ),
        embedMany: vi.fn(async (values: string[]) =>
          values.map(value => (value.includes("Extra") ? [-1, 0] : [1, 0])),
        ),
      },
      embeddingModel: "test",
    })
    await worker.runOne()
    other = db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: "revise-extra",
      name: "Extra",
      summary: "Extra",
      files: { "SKILL.md": "# Extra" },
      sourceUrl: "https://example.com/extra",
      changeSummary: "extra",
    })
    phase = "other"
    await worker.runOne()
    phase = "revise"
    db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: skill.slug,
      name: skill.name,
      summary: skill.summary,
      files: { "SKILL.md": "# Updated" },
      sourceUrl: "https://example.com/u",
      changeSummary: "u",
    })
    await worker.runOne()
    expect(db.listKnowledgeSkillQueue().find(task => task.skillId === skill.id)).toMatchObject({
      status: "retry_wait",
      lastError:
        "Revision supportingSkills must preserve existing support and cite only the triggering or retrieved Skill versions",
    })
  })

  it("merges candidates across every Skill chunk embedding", async () => {
    const { db, skill } = setup()
    const seedJob = db.createJob({
      title: "Seed",
      url: "https://seed.example",
      content: "A sufficiently long readable seed page.",
    })
    const [seed] = db.completeJob(seedJob.id, [
      { title: "Second chunk", summary: "Only second", keyPoints: ["Hit"], tags: [] },
    ])
    const seedVersion = db.listCardVersions(seed.id)[0]
    db.knowledgeRetriever.indexCard(
      { id: seed.id, versionId: seedVersion.id, domain: "seed.example", text: "Second chunk" },
      { model: "test", vector: [0, 1] },
    )
    db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: skill.slug,
      name: skill.name,
      summary: skill.summary,
      files: { "SKILL.md": "First chunk\n\nSecond chunk" },
      sourceUrl: "https://example.com/2",
      changeSummary: "two chunks",
    })
    let prompt = ""
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async value => {
          prompt = value
          return { decisions: [{ operation: "unchanged" as const, reason: "none" }] }
        }),
        embedMany: vi.fn(async (values: string[]) =>
          values.map((_, index) => (index === 0 ? [1, 0] : [0, 1])),
        ),
      },
      embeddingModel: "test",
    })
    await worker.runOne()
    expect(prompt).toContain(seed.id)
  })

  it("supplies complete current multi-Skill provenance for revision", async () => {
    const { db, skill, version } = setup()
    const other = db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: "other-provenance",
      name: "Other Provenance",
      summary: "Other",
      files: { "SKILL.md": "# Other provenance" },
      sourceUrl: "https://example.com/other",
      changeSummary: "create",
    })
    let phase = "seed",
      prompt = ""
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async value => {
          prompt = value
          if (phase === "seed" && value.includes(`Skill ID: ${other.skill.id}`)) {
            return {
              decisions: [
                {
                  operation: "create" as const,
                  card: {
                    title: "Shared provenance",
                    summary: "Shared",
                    keyPoints: ["Fact"],
                    tags: [],
                  },
                  changeReason: "create",
                  supportingSkills: [
                    { skillId: other.skill.id, skillVersionId: other.version!.id },
                  ],
                },
              ],
            }
          }
          if (phase === "seed")
            return { decisions: [{ operation: "unchanged" as const, reason: "other queue" }] }
          if (phase === "archive")
            return {
              decisions: [
                {
                  operation: "archive" as const,
                  cardId: db.listCards()[0].id,
                  reason: "invalid multi-source archive",
                },
              ],
            }
          return {
            decisions: [
              {
                operation: "revise" as const,
                cardId: db.listCards()[0].id,
                card: { title: "Shared revised", summary: "Shared", keyPoints: ["Fact"], tags: [] },
                changeReason: "revise",
                supportingSkills: [
                  {
                    skillId: skill.id,
                    skillVersionId: db.getDomainSkillById(skill.id)!.currentVersionId,
                  },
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
    phase = "revise"
    const firstUpdate = db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: skill.slug,
      name: skill.name,
      summary: skill.summary,
      files: { "SKILL.md": "# Persisted fact updated" },
      sourceUrl: "https://example.com/update",
      changeSummary: "update",
    })
    await worker.runOne()
    const updated = db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: skill.slug,
      name: skill.name,
      summary: skill.summary,
      files: { "SKILL.md": "# Persisted fact updated again" },
      sourceUrl: "https://example.com/update-2",
      changeSummary: "update again",
    })
    await worker.runOne()
    expect(prompt).toContain(`${skill.id} / ${firstUpdate.version!.id}`)
    expect(prompt).toContain(`${other.skill.id} / ${other.version!.id}`)
    expect(prompt).toContain("Other Provenance")
    expect(db.listCardSources(db.listCards()[0].id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ skillId: skill.id, skillVersionId: updated.version!.id }),
        expect.objectContaining({ skillId: other.skill.id, skillVersionId: other.version!.id }),
      ]),
    )
    phase = "archive"
    db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: skill.slug,
      name: skill.name,
      summary: skill.summary,
      files: { "SKILL.md": "# Archive attempt" },
      sourceUrl: "https://example.com/archive-attempt",
      changeSummary: "archive attempt",
    })
    await worker.runOne()
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({
      status: "retry_wait",
      lastError: "Archive is invalid while non-trigger Skill support remains",
    })
    expect(db.listCards()).toHaveLength(1)
  })

  it("maps non-default similarity settings to retriever option names", async () => {
    const { db } = setup()
    db.getCardSettings = () => ({ similarityThreshold: 0.55, topK: 3 })
    const original = db.knowledgeRetriever.findSimilarCards.bind(db.knowledgeRetriever)
    const spy = vi.spyOn(db.knowledgeRetriever, "findSimilarCards").mockImplementation(original)
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async () => ({
          decisions: [{ operation: "unchanged" as const, reason: "none" }],
        })),
        embedMany: vi.fn(async (values: string[]) => values.map(() => [1, 0])),
      },
      embeddingModel: "test",
    })
    await worker.runOne()
    expect(spy).toHaveBeenCalledWith([1, 0], { model: "test", threshold: 0.55, topK: 3 })
  })

  it("rejects unsafe timing configuration", () => {
    const { db } = setup()
    const model = { reconcile: vi.fn(), embedMany: vi.fn() }
    expect(() => createCardWorker({ db, model, embeddingModel: "test", leaseMs: 0 })).toThrow()
    expect(() =>
      createCardWorker({ db, model, embeddingModel: "test", retryBaseMs: 20, retryMaxMs: 10 }),
    ).toThrow()
    expect(() =>
      createCardWorker({
        db,
        model,
        embeddingModel: "test",
        retryBaseMs: Number.POSITIVE_INFINITY,
      }),
    ).toThrow()
  })

  it("records a wake that arrives after an idle lease but before flight cleanup", async () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    const originalLease = db.leaseKnowledgeSkillChange.bind(db)
    let worker: ReturnType<typeof createCardWorker>
    let injected = false
    db.leaseKnowledgeSkillChange = (now, leaseMs) => {
      const result = originalLease(now, leaseMs)
      if (!result && !injected) {
        injected = true
        queueMicrotask(() => {
          db.applyDomainSkillVersion({
            domain: "race.example",
            slug: "race",
            name: "Race",
            summary: "Race",
            files: { "SKILL.md": "# Race" },
            sourceUrl: "https://race.example",
            changeSummary: "race",
          })
          worker.wake()
        })
      }
      return result
    }
    worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async () => ({
          decisions: [{ operation: "unchanged" as const, reason: "none" }],
        })),
        embedMany: vi.fn(async (values: string[]) => values.map(() => [1, 0])),
      },
      embeddingModel: "test",
    })
    worker.wake()
    await new Promise(resolve => setImmediate(resolve))
    await worker.stop()
    expect(db.listKnowledgeSkillQueue()).toEqual([])
  })

  it("keeps high-attempt retry timestamps within safe integer bounds", async () => {
    const { db } = setup()
    let clock = 1_000
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async () => {
          throw new Error("still down")
        }),
        embedMany: vi.fn(async (values: string[]) => values.map(() => [1, 0])),
      },
      embeddingModel: "test",
      now: () => clock,
      retryBaseMs: 1,
      retryMaxMs: 2_147_483_647,
    })
    for (let attempt = 0; attempt < 40; attempt++) {
      await worker.runOne()
      const task = db.listKnowledgeSkillQueue()[0]
      expect(Number.isSafeInteger(task.nextAttemptAt)).toBe(true)
      clock = task.nextAttemptAt!
    }
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({ attempts: 40 })
  })

  it("schedules and wakes the earliest retry without another Skill change", async () => {
    const { db } = setup()
    let clock = 100
    let scheduled: (() => void) | undefined
    const clearRetry = vi.fn()
    const embedMany = vi
      .fn<(values: string[]) => Promise<number[][]>>()
      .mockRejectedValueOnce(new Error("temporary embedding failure"))
      .mockImplementation(async values => values.map(() => [1, 0]))
    const worker = createCardWorker({
      db,
      model: {
        embedMany,
        reconcile: vi.fn(async () => ({
          decisions: [{ operation: "unchanged" as const, reason: "done" }],
        })),
      },
      embeddingModel: "test",
      now: () => clock,
      retryBaseMs: 10,
      retryMaxMs: 10,
      scheduleRetry: (callback, delay) => {
        expect(delay).toBe(10)
        scheduled = callback
        return callback
      },
      clearRetry,
    })

    worker.wake()
    await new Promise(resolve => setImmediate(resolve))
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({ status: "retry_wait" })
    clock = 110
    scheduled!()
    await new Promise(resolve => setImmediate(resolve))
    await worker.stop()
    expect(embedMany).toHaveBeenCalledTimes(2)
    expect(db.listKnowledgeSkillQueue()).toEqual([])
  })

  it("clears a scheduled retry when the worker stops", async () => {
    const { db } = setup()
    const clearRetry = vi.fn()
    const worker = createCardWorker({
      db,
      model: {
        embedMany: vi.fn(async () => {
          throw new Error("still unavailable")
        }),
        reconcile: vi.fn(),
      },
      embeddingModel: "test",
      now: () => 100,
      scheduleRetry: callback => callback,
      clearRetry,
    })
    worker.wake()
    await new Promise(resolve => setImmediate(resolve))
    await worker.stop()
    expect(clearRetry).toHaveBeenCalledOnce()
  })

  it("does not inspect retry state after stop begins during an active attempt", async () => {
    const { db } = setup()
    let rejectEmbedding: (error: Error) => void = () => undefined
    const embedding = new Promise<number[][]>((_resolve, reject) => {
      rejectEmbedding = reject
    })
    const nextAttempt = vi.spyOn(db, "nextKnowledgeSkillAttemptAt")
    const worker = createCardWorker({
      db,
      model: { embedMany: vi.fn(() => embedding), reconcile: vi.fn() },
      embeddingModel: "test",
    })
    worker.wake()
    await new Promise(resolve => setImmediate(resolve))
    const stopped = worker.stop()
    rejectEmbedding(new Error("shutdown failure"))
    await stopped
    expect(nextAttempt).not.toHaveBeenCalled()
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
    let phase = "seed"
    const worker = createCardWorker({
      db,
      model: {
        reconcile: vi.fn(async prompt => {
          if (phase === "seed" && !prompt.includes(`Skill ID: ${other.skill.id}`))
            return { decisions: [{ operation: "unchanged" as const, reason: "seed trigger" }] }
          if (phase === "revise")
            return {
              decisions: [
                {
                  operation: "revise" as const,
                  cardId: db.listCards()[0].id,
                  card: { title: "Shared", summary: "Shared", keyPoints: ["Fact"], tags: [] },
                  changeReason: "shared",
                  supportingSkills: [
                    { skillId: other.skill.id, skillVersionId: other.version!.id },
                    {
                      skillId: skill.id,
                      skillVersionId: db.getDomainSkillById(skill.id)!.currentVersionId,
                    },
                  ],
                },
              ],
            }
          return {
            decisions: [
              {
                operation: "create" as const,
                card: { title: "Shared", summary: "Shared", keyPoints: ["Fact"], tags: [] },
                changeReason: "shared",
                supportingSkills: [{ skillId: other.skill.id, skillVersionId: other.version!.id }],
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
    phase = "revise"
    db.applyDomainSkillVersion({
      domain: skill.domain,
      slug: skill.slug,
      name: skill.name,
      summary: skill.summary,
      files: { "SKILL.md": "# Support shared" },
      sourceUrl: "https://example.com/shared",
      changeSummary: "support shared",
    })
    await worker.runOne()
    db.applyDomainSkillOperations(
      [{ operation: "delete", skillId: skill.id, changeSummary: "delete" }],
      { domain: skill.domain, sourceUrl: "https://example.com/delete" },
    )
    await worker.runOne()
    expect(db.listCards()).toMatchObject([{ title: "Shared" }])
  })
})
