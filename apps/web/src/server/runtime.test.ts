import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createDatabase, chunkKnowledgeSkill } from "@browser-distill/db"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resetRuntime, runtime } from "./runtime"
import { createCardSnapshotStream } from "./card-stream"

describe("server runtime lifecycle", () => {
  const previousPath = process.env.DATABASE_PATH
  const previousEmbeddingModel = process.env.DEEPSEEK_EMBEDDING_MODEL
  const temporaryDirectories: string[] = []
  beforeEach(() => {
    process.env.DATABASE_PATH = ":memory:"
  })
  afterEach(async () => {
    await resetRuntime()
    if (previousPath === undefined) delete process.env.DATABASE_PATH
    else process.env.DATABASE_PATH = previousPath
    if (previousEmbeddingModel === undefined) delete process.env.DEEPSEEK_EMBEDDING_MODEL
    else process.env.DEEPSEEK_EMBEDDING_MODEL = previousEmbeddingModel
    temporaryDirectories.splice(0).forEach(path => rmSync(path, { recursive: true, force: true }))
  })

  it("stops the singleton worker before closing its database", async () => {
    const active = runtime()
    let release: () => void = () => undefined
    const stopped = new Promise<void>(resolve => {
      release = resolve
    })
    vi.spyOn(active.cardWorker, "stop").mockReturnValue(stopped)
    const close = vi.spyOn(active.db, "close")

    const shutdown = resetRuntime()
    expect(close).not.toHaveBeenCalled()
    release()
    await shutdown
    expect(close).toHaveBeenCalledOnce()
  })

  it("creates only one worker per active runtime", () => {
    expect(runtime()).toBe(runtime())
  })

  it("shares concurrent shutdown and rejects runtime access until close completes", async () => {
    const active = runtime()
    let release: () => void = () => undefined
    vi.spyOn(active.cardWorker, "stop").mockReturnValue(
      new Promise<void>(resolve => {
        release = resolve
      }),
    )
    const first = resetRuntime()
    const second = resetRuntime()
    expect(second).toBe(first)
    expect(() => runtime()).toThrow("shutting down")
    release()
    await first
    expect(runtime()).not.toBe(active)
  })

  it("clears shutdown ownership even when database close throws", async () => {
    const active = runtime()
    vi.spyOn(active.db, "close").mockImplementation(() => {
      throw new Error("close failed")
    })
    await expect(resetRuntime()).rejects.toThrow("close failed")
    expect(runtime()).not.toBe(active)
  })

  it("disconnects an old SSE across reset and reconnects on the stable global hub", async () => {
    const active = runtime()
    const scheduled: Array<() => void> = []
    const reader = createCardSnapshotStream({
      getSnapshot: active.getCardSnapshot,
      subscribe: active.cardEvents.subscribe,
      signal: new AbortController().signal,
      schedule: callback => (scheduled.push(callback), callback),
      clearSchedule: () => undefined,
    }).getReader()
    await reader.read()
    await resetRuntime()
    scheduled[1]()
    expect((await reader.read()).done).toBe(true)

    const replacement = runtime()
    expect(replacement.cardEvents).toBe(active.cardEvents)
    const reconnect = createCardSnapshotStream({
      getSnapshot: replacement.getCardSnapshot,
      subscribe: replacement.cardEvents.subscribe,
      signal: new AbortController().signal,
      schedule: callback => callback,
      clearSchedule: () => undefined,
    }).getReader()
    expect(new TextDecoder().decode((await reconnect.read()).value)).toContain("event: snapshot")
    await reconnect.cancel()
  })

  function persistentDatabase() {
    const directory = mkdtempSync(join(tmpdir(), "browser-distill-runtime-"))
    temporaryDirectories.push(directory)
    const path = join(directory, "runtime.db")
    process.env.DATABASE_PATH = path
    process.env.DEEPSEEK_EMBEDDING_MODEL = "runtime-model"
    return { path, db: createDatabase(path) }
  }

  it("recovers an expired lease and wakes it on startup", async () => {
    const { db } = persistentDatabase()
    const applied = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "expired",
      name: "Expired",
      summary: "Expired",
      files: { "SKILL.md": "# Expired" },
      sourceUrl: "https://example.com",
      changeSummary: "create",
    })
    db.leaseKnowledgeSkillChange(1, 1)
    db.close()

    const active = runtime()
    await vi.waitFor(() =>
      expect(active.db.listKnowledgeSkillQueue()[0]).toMatchObject({
        skillId: applied.skill.id,
        status: "retry_wait",
        attempts: 2,
      }),
    )
  })

  it("does not re-enqueue a complete current-model Skill index", () => {
    const { db } = persistentDatabase()
    const applied = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "complete",
      name: "Complete",
      summary: "Complete",
      files: { "SKILL.md": "# Complete" },
      sourceUrl: "https://example.com",
      changeSummary: "create",
    })
    db.completeKnowledgeSkillChange(
      applied.skill.id,
      db.leaseKnowledgeSkillChange(Date.now(), 1_000)!.generation,
      db.listKnowledgeSkillQueue()[0].leaseToken!,
    )
    const chunks = chunkKnowledgeSkill(applied.version!)
    db.knowledgeRetriever.indexSkill(applied.version!, {
      model: "runtime-model",
      vectors: chunks.map(() => [1, 0]),
    })
    db.close()
    expect(runtime().db.listKnowledgeSkillQueue()).toEqual([])
  })

  it("enqueues a model-mismatched Skill index idempotently", async () => {
    const { db } = persistentDatabase()
    const applied = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "stale",
      name: "Stale",
      summary: "Stale",
      files: { "SKILL.md": "One\n\nTwo" },
      sourceUrl: "https://example.com",
      changeSummary: "create",
    })
    const lease = db.leaseKnowledgeSkillChange(Date.now(), 1_000)!
    db.completeKnowledgeSkillChange(lease.skillId, lease.generation, lease.leaseToken)
    const chunks = chunkKnowledgeSkill(applied.version!)
    db.knowledgeRetriever.indexSkill(applied.version!, {
      model: "old-model",
      vectors: chunks.map(() => [1, 0]),
    })
    db.close()

    let active = runtime()
    await vi.waitFor(() => expect(active.db.listKnowledgeSkillQueue()).toHaveLength(1))
    const generation = active.db.listKnowledgeSkillQueue()[0].generation
    await resetRuntime()
    active = runtime()
    expect(active.db.listKnowledgeSkillQueue()[0].generation).toBe(generation)
  })

  it("enqueues a Skill when one deterministic indexed chunk is missing", async () => {
    const { db } = persistentDatabase()
    const applied = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "partial",
      name: "Partial",
      summary: "Partial",
      files: { "SKILL.md": "One\n\nTwo" },
      sourceUrl: "https://example.com",
      changeSummary: "create",
    })
    const lease = db.leaseKnowledgeSkillChange(Date.now(), 1_000)!
    db.completeKnowledgeSkillChange(lease.skillId, lease.generation, lease.leaseToken)
    const chunks = chunkKnowledgeSkill(applied.version!)
    db.knowledgeRetriever.indexSkill(applied.version!, {
      model: "runtime-model",
      vectors: chunks.map(() => [1, 0]),
    })
    ;(db as any).sqlite
      .prepare("DELETE FROM knowledge_skill_embedding_items WHERE chunk_id=?")
      .run(chunks[0].id)
    db.close()

    const active = runtime()
    await vi.waitFor(() => expect(active.db.listKnowledgeSkillQueue()).toHaveLength(1))
  })
})
