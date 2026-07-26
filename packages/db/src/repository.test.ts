import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createHash, randomUUID } from "node:crypto"
import { unlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import Database from "better-sqlite3"
import { createDatabase, DistillDatabase } from "./index"

describe("DistillDatabase", () => {
  const writingNode = {
    id: "node-1",
    childIds: [],
    domPath: [0],
    tag: "p",
    attributes: {},
    directText: "上下文",
    stats: { childCount: 0, textChars: 3 },
  }
  const writingInput = {
    pageUrl: "https://example.com/doc?utm_source=test#section",
    pageTitle: "Doc",
    originatingTabId: 7,
    requirement: "写产业分析",
    anchor: { anchorId: "a1", hashId: "h1", offset: 1, documentToken: "d1", capturedAt: 10 },
    documentContext: {
      treeId: "tree-1",
      treeVersion: 1,
      activeNodeId: "node-1",
      initialDisclosure: { treeId: "tree-1", version: 1, nodes: [{ ...writingNode, depth: 0 }] },
      caretDisclosure: {
        treeId: "tree-1",
        version: 1,
        activeNodeId: "node-1",
        ancestors: [],
        active: writingNode,
        precedingSiblings: [],
        followingSiblings: [],
        children: [],
        caret: { before: "上", after: "下文" },
      },
      semanticSignature: { regionKey: "region", digest: "digest", tokens: ["上下文"] },
      recentEdits: [],
    },
  }

  it("keeps favorite as the only card feedback state", () => {
    const db = createDatabase(":memory:")
    const job = db.createJob({
      title: "Feedback",
      url: "https://example.com/feedback",
      content: "A sufficiently long feedback fixture body.",
    })
    const [card] = db.completeJob(job.id, [
      { title: "Card", summary: "Summary", keyPoints: ["Point"], tags: [] },
    ])

    const updated = db.updateFeedback(card.id, { favorite: true })
    expect(updated).toMatchObject({ favorite: true })
    expect(updated).not.toHaveProperty("preference")
    db.close()
  })
  let db: DistillDatabase
  beforeEach(() => {
    db = createDatabase(":memory:")
  })

  it("retrieves current cards and cross-domain Skill chunks by generated keywords", () => {
    const job = db.createJob({
      title: "Seed",
      url: "https://seed.example",
      content: "A sufficiently long seed page for keyword retrieval.",
    })
    const [card] = db.completeJob(job.id, [
      {
        title: "React Fiber updateQueue",
        summary: "Concurrent update scheduling",
        keyPoints: ["Queues pending updates"],
        tags: ["React"],
      },
    ])
    const other = db.applyDomainSkillVersion({
      domain: "other.example",
      slug: "fiber",
      name: "Fiber internals",
      summary: "React scheduling",
      files: { "SKILL.md": "# Fiber\n\nupdateQueue stores pending concurrent updates." },
      sourceUrl: "https://other.example/fiber",
      changeSummary: "create",
    })
    const trigger = db.applyDomainSkillVersion({
      domain: "trigger.example",
      slug: "trigger",
      name: "Trigger",
      summary: "Trigger",
      files: { "SKILL.md": "# Trigger" },
      sourceUrl: "https://trigger.example",
      changeSummary: "create",
    })

    expect(db.findCardsByKeywords(["fiber", "updateQueue"], { topK: 3 })[0]).toMatchObject({
      cardId: card.id,
      versionId: db.listCardVersions(card.id)[0].id,
    })
    expect(
      db.findKnowledgeByKeywords(["pending", "updateQueue"], {
        topK: 3,
        excludeSkillId: trigger.skill.id,
      })[0],
    ).toMatchObject({ skillId: other.skill.id, versionId: other.version!.id })
  })
  it("reports no scheduled retry after the database is closed", () => {
    db.close()
    expect(db.nextKnowledgeSkillAttemptAt()).toBeUndefined()
    db = createDatabase(":memory:")
  })
  afterEach(() => db.close())

  it("stores favorite card feedback", () => {
    const job = db.createJob({
      title: "Page",
      url: "https://example.com",
      content: "A sufficiently long readable page body.",
    })
    const [card] = db.completeJob(job.id, [
      { title: "Idea", summary: "Summary", keyPoints: ["Point"], tags: [] },
    ])
    db.updateFeedback(card.id, { favorite: true })
    expect(db.listCards()[0]).toMatchObject({ favorite: true })
    expect(db.listCards()[0]).not.toHaveProperty("preference")
  })

  it("clears business data while preserving settings", () => {
    db.updateSettings({ similarityThreshold: 0.9, topK: 8 })
    db.createSkill("Preference", "Prefer examples")
    db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "knowledge",
      name: "Knowledge",
      summary: "Summary",
      files: { "SKILL.md": "# Knowledge" },
      sourceUrl: "https://example.com",
      changeSummary: "Created",
    })
    const job = db.createJob({
      title: "Page",
      url: "https://example.com",
      content: "A sufficiently long body.",
    })
    db.completeJob(job.id, [{ title: "Card", summary: "Summary", keyPoints: ["Point"], tags: [] }])
    const knowledge = db.listDomainSkills("example.com")[0]
    const knowledgeVersion = db.getDomainSkillVersion(knowledge.id, knowledge.currentVersionId)!
    db.knowledgeRetriever.indexSkill(knowledgeVersion, {
      model: "embedding",
      vectors: [[1, 0]],
    })

    db.clearBusinessData()

    expect(db.listCards()).toEqual([])
    expect(db.listSkills()).toEqual([])
    expect(db.listDomainSkills()).toEqual([])
    expect(db.getSettings()).toEqual({ similarityThreshold: 0.9, topK: 8 })
    const next = db.applyDomainSkillVersion({
      domain: "after.example",
      slug: "knowledge",
      name: "Knowledge after clear",
      summary: "Summary",
      files: { "SKILL.md": "# Fresh knowledge" },
      sourceUrl: "https://after.example",
      changeSummary: "Created",
    })
    expect(() =>
      db.knowledgeRetriever.indexSkill(next.version!, {
        model: "embedding",
        vectors: [[1, 0]],
      }),
    ).not.toThrow()
  })

  it("persists URL-scoped writing history and cascades task events", () => {
    const task = db.createWritingTask(writingInput)
    db.appendWritingTaskEvent(task.id, {
      sequence: 1,
      event: { type: "draft-append", text: "正文" },
    })

    expect(task.normalizedPageUrl).toBe("https://example.com/doc")
    expect(db.listWritingTasks({ url: "https://example.com/doc#other" })).toEqual([
      expect.objectContaining({ id: task.id, requirement: "写产业分析" }),
    ])
    expect(db.listWritingTaskEvents(task.id)).toEqual([
      expect.objectContaining({ sequence: 1, event: { type: "draft-append", text: "正文" } }),
    ])

    db.deleteWritingTask(task.id)
    expect(db.getWritingTask(task.id)).toBeUndefined()
    expect(db.listWritingTaskEvents(task.id)).toEqual([])
  })

  it("fails interrupted writing tasks while preserving their partial drafts", () => {
    const task = db.createWritingTask(writingInput)
    db.updateWritingTask(task.id, { status: "generating", draft: "未完成草稿" })

    expect(db.failInterruptedWritingTasks()).toBe(1)
    expect(db.getWritingTask(task.id)).toMatchObject({
      status: "failed",
      draft: "未完成草稿",
      insertable: false,
      error: "Writing task interrupted by service restart",
    })
  })

  it("includes persisted writing history in clearBusinessData", () => {
    const task = db.createWritingTask(writingInput)
    db.appendWritingTaskEvent(task.id, {
      sequence: 1,
      event: { type: "status", status: "researching" },
    })

    db.clearBusinessData()

    expect(db.listWritingTasks()).toEqual([])
    expect(db.listWritingTaskEvents(task.id)).toEqual([])
  })

  it("reopens a legacy file with nullable card jobs without losing provenance", () => {
    db.close()
    const path = join(tmpdir(), `browser-distill-card-migration-${randomUUID()}.sqlite`)
    const legacy = new Database(path)
    legacy.pragma("foreign_keys = ON")
    legacy.exec(`
      CREATE TABLE pages (id TEXT PRIMARY KEY,title TEXT NOT NULL,url TEXT NOT NULL,content TEXT NOT NULL,description TEXT,created_at INTEGER NOT NULL);
      CREATE TABLE jobs (id TEXT PRIMARY KEY,page_id TEXT NOT NULL REFERENCES pages(id),status TEXT NOT NULL,error TEXT,created_at INTEGER NOT NULL,completed_at INTEGER);
      CREATE TABLE cards (id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES jobs(id),title TEXT NOT NULL,summary TEXT NOT NULL,key_points TEXT NOT NULL,tags TEXT NOT NULL,source_context TEXT,favorite INTEGER NOT NULL DEFAULT 0,preference TEXT,created_at INTEGER NOT NULL,current_version_id TEXT,archived_at INTEGER);
      CREATE TABLE feedback_events (id INTEGER PRIMARY KEY AUTOINCREMENT,card_id TEXT NOT NULL REFERENCES cards(id),card_title TEXT NOT NULL,signal TEXT NOT NULL,created_at INTEGER NOT NULL);
      CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK(id=1),auto_review_enabled INTEGER NOT NULL,review_interval_minutes INTEGER NOT NULL,card_similarity_threshold REAL NOT NULL,card_similarity_top_k INTEGER NOT NULL);
      CREATE TABLE skills (id TEXT PRIMARY KEY,name TEXT NOT NULL,enabled INTEGER NOT NULL,active_version_id TEXT,created_at INTEGER NOT NULL);
      CREATE TABLE skill_versions (id TEXT PRIMARY KEY,skill_id TEXT NOT NULL REFERENCES skills(id),content TEXT NOT NULL,rationale TEXT NOT NULL,created_at INTEGER NOT NULL);
      CREATE TABLE knowledge_card_versions (id TEXT PRIMARY KEY,card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,parent_version_id TEXT REFERENCES knowledge_card_versions(id),title TEXT NOT NULL,summary TEXT NOT NULL,key_points TEXT NOT NULL,tags TEXT NOT NULL,source_context TEXT,change_reason TEXT NOT NULL,created_at INTEGER NOT NULL);
      INSERT INTO pages VALUES ('p','Page','https://example.com','body',NULL,1);
      INSERT INTO jobs VALUES ('j','p','succeeded',NULL,1,2);
      INSERT INTO cards VALUES ('c','j','Card','Summary','["Point"]','[]',NULL,1,'like',1,'v',NULL);
      INSERT INTO knowledge_card_versions VALUES ('v','c',NULL,'Card','Summary','["Point"]','[]',NULL,'legacy',1);
      INSERT INTO feedback_events(card_id,card_title,signal,created_at) VALUES ('c','Card','like',2);
      INSERT INTO settings VALUES (1,0,120,0.9,8);
      INSERT INTO skills VALUES ('pref','Existing preference',1,'pref-v1',1);
      INSERT INTO skill_versions VALUES ('pref-v1','pref','Prefer boundaries','legacy',1);
    `)
    legacy.close()
    db = createDatabase(path)
    const raw = new Database(path, { readonly: true })
    expect(
      (raw.pragma("table_info(cards)") as Array<{ name: string; notnull: number }>).find(
        column => column.name === "job_id",
      )?.notnull,
    ).toBe(0)
    expect((raw.prepare("SELECT count(*) count FROM pages").get() as { count: number }).count).toBe(
      1,
    )
    expect((raw.prepare("SELECT count(*) count FROM jobs").get() as { count: number }).count).toBe(
      1,
    )
    expect(
      raw
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('feedback_events','reviews')",
        )
        .get(),
    ).toBeUndefined()
    raw.close()
    expect(db.listCards()).toMatchObject([{ id: "c", favorite: true }])
    expect(db.listCards()[0]).not.toHaveProperty("preference")
    expect(db.listCardVersions("c")).toMatchObject([{ id: "v", changeReason: "legacy" }])
    expect(db.getSettings()).toEqual({ similarityThreshold: 0.9, topK: 8 })
    expect(db.listSkills()[0]).toMatchObject({ id: "pref", name: "Existing preference" })
    db.close()
    unlinkSync(path)
    db = createDatabase(":memory:")
  })

  it("does not overwrite a succeeded job when a late failure is reported", () => {
    const job = db.createJob({
      title: "Page",
      url: "https://example.com",
      content: "A sufficiently long readable page body.",
    })
    db.completeJob(job.id, [])
    db.failJob(job.id, "late failure")
    expect(
      (db as any).sqlite.prepare("SELECT status,error FROM jobs WHERE id=?").get(job.id),
    ).toEqual({ status: "succeeded", error: null })
  })

  it("creates default settings and versioned skills", () => {
    expect(db.getSettings()).toEqual({ similarityThreshold: 0.82, topK: 5 })
    const skill = db.createSkill("Interests", "Prefer systems topics", true, "manual")
    expect(db.addSkillVersion(skill.id, "Prefer systems topics", "duplicate").changed).toBe(false)
    expect(db.addSkillVersion(skill.id, "Prefer databases", "review").changed).toBe(true)
    expect(db.listSkills()[0].versions).toHaveLength(2)
  })

  it("resolves only explicitly selected enabled Skills in request order", () => {
    const first = db.createSkill("First", "first-content")
    const second = db.createSkill("Second", "second-content")
    const disabled = db.createSkill("Disabled", "disabled-content", false)

    expect(db.activeSkillsByIds([])).toEqual([])
    expect(
      db.activeSkillsByIds([second.id, "missing", first.id, second.id, disabled.id]),
    ).toEqual([
      { id: second.id, name: "Second", content: "second-content" },
      { id: first.id, name: "First", content: "first-content" },
    ])
  })

  it("migrates a legacy card to exactly one immutable initial version", () => {
    db.close()
    const path = join(tmpdir(), `browser-distill-${randomUUID()}.sqlite`)
    const sqlite = new Database(path)
    sqlite.exec(`
      CREATE TABLE pages (id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, content TEXT NOT NULL, description TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE jobs (id TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES pages(id), status TEXT NOT NULL, error TEXT, created_at INTEGER NOT NULL, completed_at INTEGER);
      CREATE TABLE cards (id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), title TEXT NOT NULL, summary TEXT NOT NULL, key_points TEXT NOT NULL, tags TEXT NOT NULL, source_context TEXT, favorite INTEGER NOT NULL DEFAULT 0, preference TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE knowledge_card_versions (id TEXT PRIMARY KEY, card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE, parent_version_id TEXT REFERENCES knowledge_card_versions(id), title TEXT NOT NULL, summary TEXT NOT NULL, key_points TEXT NOT NULL, tags TEXT NOT NULL, source_context TEXT, change_reason TEXT NOT NULL, created_at INTEGER NOT NULL);
      INSERT INTO pages VALUES ('page-1','Page','https://example.com','content',NULL,100);
      INSERT INTO jobs VALUES ('job-1','page-1','succeeded',NULL,100,100);
      INSERT INTO cards VALUES ('card-1','job-1','Legacy','Summary','["Point"]','["tag"]',NULL,1,'like',100);
      INSERT INTO cards VALUES ('card-2','job-1','Other','Other','["Other"]','[]',NULL,0,NULL,90);
      INSERT INTO knowledge_card_versions VALUES ('legacy-card-1','card-2',NULL,'Other','Other','["Other"]','[]',NULL,'existing',90);
    `)
    sqlite.close()
    db = createDatabase(path)
    expect(db.listCardVersions("card-1")).toHaveLength(1)
    expect(db.listCards()[0]).toMatchObject({
      id: "card-1",
      title: "Legacy",
      favorite: true,
    })
    db.close()
    db = createDatabase(path)
    expect(db.listCardVersions("card-1")).toHaveLength(1)
    db.close()
    unlinkSync(path)
    db = createDatabase(":memory:")
  })

  it("coalesces queued skill changes by skill ID", () => {
    db.enqueueKnowledgeSkillChange("skill-1", "v1", "upsert")
    db.enqueueKnowledgeSkillChange("skill-1", "v2", "upsert")
    expect(db.listKnowledgeSkillQueue()).toMatchObject([
      { skillId: "skill-1", targetVersionId: "v2", status: "pending", generation: 2 },
    ])
  })

  it("keeps a newer generation pending when an older lease completes", () => {
    db.enqueueKnowledgeSkillChange("skill-1", "v1", "upsert")
    const leased = db.leaseKnowledgeSkillChange(100, 50)!
    db.enqueueKnowledgeSkillChange("skill-1", "v2", "upsert")
    db.completeKnowledgeSkillChange(leased.skillId, leased.generation, leased.leaseToken)
    expect(db.listKnowledgeSkillQueue()).toMatchObject([
      { targetVersionId: "v2", status: "pending", generation: 2 },
    ])
  })

  it("keeps a newer generation pending when an older lease retries", () => {
    db.enqueueKnowledgeSkillChange("skill-1", "v1", "upsert")
    const leased = db.leaseKnowledgeSkillChange(100, 50)!
    db.enqueueKnowledgeSkillChange("skill-1", "v2", "upsert")
    expect(
      db.retryKnowledgeSkillChange(
        leased.skillId,
        leased.generation,
        leased.leaseToken,
        "failed",
        500,
      ),
    ).toBe(false)
    expect(db.listKnowledgeSkillQueue()).toMatchObject([
      { targetVersionId: "v2", status: "pending", generation: 2, lastError: null },
    ])
  })

  it("recovers an expired processing lease", () => {
    db.enqueueKnowledgeSkillChange("skill-1", "v1", "upsert")
    expect(db.leaseKnowledgeSkillChange(100, 50)?.generation).toBe(1)
    expect(db.leaseKnowledgeSkillChange(149, 50)).toBeUndefined()
    expect(db.leaseKnowledgeSkillChange(150, 50)).toMatchObject({
      skillId: "skill-1",
      status: "processing",
      attempts: 2,
    })
  })

  it("rejects completion and retry from an expired lease after the same generation is re-leased", () => {
    db.enqueueKnowledgeSkillChange("skill-1", "v1", "upsert")
    const expired = db.leaseKnowledgeSkillChange(100, 50)!
    const active = db.leaseKnowledgeSkillChange(150, 50)!
    expect(active.leaseToken).not.toBe(expired.leaseToken)
    expect(
      db.completeKnowledgeSkillChange(expired.skillId, expired.generation, expired.leaseToken),
    ).toBe(false)
    expect(
      db.retryKnowledgeSkillChange(
        expired.skillId,
        expired.generation,
        expired.leaseToken,
        "stale",
        500,
      ),
    ).toBe(false)
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({
      status: "processing",
      leaseToken: active.leaseToken,
      leaseExpiresAt: 200,
    })
  })

  it("does not let an old generation clear a newer generation's active lease", () => {
    db.enqueueKnowledgeSkillChange("skill-1", "v1", "upsert")
    const old = db.leaseKnowledgeSkillChange(100, 50)!
    db.enqueueKnowledgeSkillChange("skill-1", "v2", "upsert")
    expect(db.completeKnowledgeSkillChange(old.skillId, old.generation, old.leaseToken)).toBe(false)
    const active = db.leaseKnowledgeSkillChange(110, 50)!
    expect(active.generation).toBe(2)
    expect(db.completeKnowledgeSkillChange(old.skillId, old.generation, old.leaseToken)).toBe(false)
    expect(
      db.retryKnowledgeSkillChange(old.skillId, old.generation, old.leaseToken, "stale", 500),
    ).toBe(false)
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({
      generation: 2,
      status: "processing",
      leaseToken: active.leaseToken,
    })
  })

  it("retains favorite while switching immutable versions", () => {
    const job = db.createJob({
      title: "Page",
      url: "https://example.com",
      content: "A sufficiently long readable page body.",
    })
    const [card] = db.completeJob(job.id, [
      { title: "First", summary: "Summary", keyPoints: ["Point"], tags: [] },
    ])
    db.updateFeedback(card.id, { favorite: true })
    db.addKnowledgeCardVersion(card.id, {
      title: "Second",
      summary: "Revised",
      keyPoints: ["New point"],
      tags: ["new"],
      changeReason: "skill update",
    })
    expect(db.listCardVersions(card.id)).toHaveLength(2)
    expect(db.listCards()[0]).toMatchObject({
      title: "Second",
      favorite: true,
    })
  })

  it("treats a current version's null source context as authoritative", () => {
    const job = db.createJob({
      title: "Page",
      url: "https://example.com",
      content: "A sufficiently long readable page body.",
    })
    const [card] = db.completeJob(job.id, [
      {
        title: "First",
        summary: "Summary",
        keyPoints: ["Point"],
        tags: [],
        sourceContext: "legacy context",
      },
    ])
    db.addKnowledgeCardVersion(card.id, {
      title: "Second",
      summary: "Revised",
      keyPoints: ["New point"],
      tags: [],
      changeReason: "remove context",
    })
    expect(db.listCards()[0].sourceContext).toBeUndefined()
  })

  it("creates default card retrieval settings", () => {
    expect(db.getCardSettings()).toEqual({ similarityThreshold: 0.82, topK: 5 })
  })

  it("versions domain skill file snapshots and skips identical content", () => {
    const first = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "databases",
      name: "Databases",
      summary: "Storage knowledge",
      files: { "SKILL.md": "# Databases\n" },
      sourceUrl: "https://example.com/a",
      changeSummary: "created",
    })
    const unchanged = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "databases",
      name: "Databases",
      summary: "Storage knowledge",
      files: { "SKILL.md": "# Databases\n" },
      sourceUrl: "https://example.com/b",
      changeSummary: "same",
    })
    const second = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "databases",
      name: "Databases",
      summary: "Storage knowledge",
      files: { "SKILL.md": "# Databases\n\nNew fact.\n" },
      sourceUrl: "https://example.com/b",
      changeSummary: "updated",
    })
    expect(first.changed).toBe(true)
    expect(unchanged.changed).toBe(false)
    expect(second.version?.parentVersionId).toBe(first.version?.id)
    expect(db.getDomainSkill("example.com", "databases")?.versions).toHaveLength(2)
  })

  it("restores a historical snapshot as a new version", () => {
    const first = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "topic",
      name: "Topic",
      summary: "Topic",
      files: { "SKILL.md": "# One\n" },
      sourceUrl: "https://example.com/1",
      changeSummary: "one",
    })
    db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "topic",
      name: "Topic",
      summary: "Topic",
      files: { "SKILL.md": "# Two\n" },
      sourceUrl: "https://example.com/2",
      changeSummary: "two",
    })
    db.restoreDomainSkillVersion(first.skill.id, first.version!.id)
    const skill = db.getDomainSkill("example.com", "topic")!
    expect(skill.currentVersion.files["SKILL.md"]).toBe("# One\n")
    expect(skill.versions).toHaveLength(3)
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({
      skillId: skill.id,
      targetVersionId: skill.currentVersionId,
      operation: "upsert",
      generation: 3,
    })
  })

  it("atomically enqueues created, updated, and deleted domain skills", () => {
    const [created] = db.applyDomainSkillOperations(
      [
        {
          operation: "create",
          slug: "databases",
          name: "Databases",
          summary: "Storage knowledge",
          files: { "SKILL.md": "# Databases\n" },
          changeSummary: "created",
        },
      ],
      { domain: "example.com", sourceUrl: "https://example.com/one" },
    )
    const createdSkill = created.skill!
    expect(db.listKnowledgeSkillQueue()).toEqual([
      expect.objectContaining({
        skillId: createdSkill.id,
        targetVersionId: created.version?.id,
        operation: "upsert",
      }),
    ])

    const [updated] = db.applyDomainSkillOperations(
      [
        {
          operation: "update",
          skillId: createdSkill.id,
          files: { "SKILL.md": "# Databases\n\nIndexes.\n" },
          changeSummary: "updated",
        },
      ],
      { domain: "example.com", sourceUrl: "https://example.com/two" },
    )
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({
      skillId: createdSkill.id,
      targetVersionId: updated.version?.id,
      operation: "upsert",
      generation: 2,
    })

    const [deleted] = db.applyDomainSkillOperations(
      [{ operation: "delete", skillId: createdSkill.id, changeSummary: "removed" }],
      { domain: "example.com", sourceUrl: "https://example.com/three" },
    )
    expect(deleted).toMatchObject({ operation: "delete", changed: true })
    expect(db.getDomainSkillById(createdSkill.id)).toBeUndefined()
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({
      skillId: createdSkill.id,
      targetVersionId: null,
      operation: "delete",
      generation: 3,
    })
  })

  it("does not enqueue unchanged domain skill operations", () => {
    db.applyDomainSkillOperations(
      [{ operation: "unchanged", slug: "databases", changeSummary: "no new knowledge" }],
      { domain: "example.com", sourceUrl: "https://example.com/one" },
    )
    expect(db.listKnowledgeSkillQueue()).toEqual([])
  })

  it("rolls back a domain skill mutation when its queue write fails", () => {
    db.enqueueKnowledgeSkillChange = () => {
      throw new Error("injected queue failure")
    }
    expect(() =>
      db.applyDomainSkillOperations(
        [
          {
            operation: "create",
            slug: "databases",
            name: "Databases",
            summary: "Storage knowledge",
            files: { "SKILL.md": "# Databases\n" },
            changeSummary: "created",
          },
        ],
        { domain: "example.com", sourceUrl: "https://example.com/one" },
      ),
    ).toThrow("injected queue failure")
    expect(db.getDomainSkill("example.com", "databases")).toBeUndefined()
    expect(db.listKnowledgeSkillQueue()).toEqual([])
  })

  it("rolls back an update when its queue write fails", () => {
    const created = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "databases",
      name: "Databases",
      summary: "Storage knowledge",
      files: { "SKILL.md": "# Databases\n" },
      sourceUrl: "https://example.com/one",
      changeSummary: "created",
    })
    const beforeSkill = db.getDomainSkillById(created.skill.id)
    const beforeQueue = db.listKnowledgeSkillQueue()
    db.enqueueKnowledgeSkillChange = () => {
      throw new Error("injected queue failure")
    }

    expect(() =>
      db.applyDomainSkillOperations(
        [
          {
            operation: "update",
            skillId: created.skill.id,
            files: { "SKILL.md": "# Databases\n\nIndexes.\n" },
            changeSummary: "updated",
          },
        ],
        { domain: "example.com", sourceUrl: "https://example.com/two" },
      ),
    ).toThrow("injected queue failure")
    expect(db.getDomainSkillById(created.skill.id)).toEqual(beforeSkill)
    expect(db.listKnowledgeSkillQueue()).toEqual(beforeQueue)
  })

  it("rolls back a delete when its queue write fails", () => {
    const created = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "databases",
      name: "Databases",
      summary: "Storage knowledge",
      files: { "SKILL.md": "# Databases\n" },
      sourceUrl: "https://example.com/one",
      changeSummary: "created",
    })
    const beforeSkill = db.getDomainSkillById(created.skill.id)
    const beforeQueue = db.listKnowledgeSkillQueue()
    db.enqueueKnowledgeSkillChange = () => {
      throw new Error("injected queue failure")
    }

    expect(() =>
      db.applyDomainSkillOperations(
        [{ operation: "delete", skillId: created.skill.id, changeSummary: "removed" }],
        { domain: "example.com", sourceUrl: "https://example.com/delete" },
      ),
    ).toThrow("injected queue failure")
    expect(db.getDomainSkillById(created.skill.id)).toEqual(beforeSkill)
    expect(db.listKnowledgeSkillQueue()).toEqual(beforeQueue)
  })
})

describe("document snapshot sessions", () => {
  it("persists idempotent chunks, finalizes an immutable snapshot, and records session events", () => {
    const db = createDatabase(":memory:")
    const payload = Buffer.from(
      JSON.stringify({
        title: "Page",
        url: "https://example.com",
        metadata: {},
        root: { tag: "body", text: "Content" },
      }),
    )
    const upload = db.createDocumentSnapshotUpload({
      title: "Page",
      url: "https://example.com",
      expectedSize: payload.length,
      chunkSize: 32,
    })
    const chunks = Array.from({ length: Math.ceil(payload.length / 32) }, (_, index) =>
      payload.subarray(index * 32, (index + 1) * 32),
    )
    chunks.forEach((chunk, index) => {
      db.putDocumentSnapshotChunk(upload.snapshotId, index, chunk)
      db.putDocumentSnapshotChunk(upload.snapshotId, index, chunk)
    })
    expect(() =>
      db.putDocumentSnapshotChunk(upload.snapshotId, 0, Buffer.from("different")),
    ).toThrow("conflicts")

    const snapshot = db.finalizeDocumentSnapshot(
      upload.snapshotId,
      chunks.length,
      createHash("sha256").update(payload).digest("hex"),
    )
    expect(snapshot.document).toEqual(JSON.parse(payload.toString("utf8")))
    expect(() =>
      db.putDocumentSnapshotChunk(upload.snapshotId, chunks.length, Buffer.from("late")),
    ).toThrow("not uploading")

    const session = db.createDocumentReadSession(upload.snapshotId)
    db.updateDocumentReadSession(session.id, {
      status: "reading",
      phase: "Reading comments",
      toolCalls: 1,
    })
    db.addDocumentReadEvent(session.id, {
      type: "list_children",
      input: { nodeId: "comments" },
      outputSummary: "30 comments",
      nodeIds: ["comment-1"],
      characters: 500,
    })
    expect(db.getDocumentReadSession(session.id)).toMatchObject({
      status: "reading",
      phase: "Reading comments",
      toolCalls: 1,
    })
    expect(db.listDocumentReadEvents(session.id)[0]).toMatchObject({
      type: "list_children",
      characters: 500,
    })
    db.addDocumentAgentMessage(session.id, {
      stepIndex: 0,
      role: "assistant",
      kind: "tool-call",
      content: { input: { nodeId: "comments" } },
      toolName: "list_children",
      toolCallId: "call-1",
    })
    db.addDocumentAgentMessage(session.id, {
      stepIndex: 0,
      role: "tool",
      kind: "tool-result",
      content: { text: "x".repeat(300_000) },
      toolName: "list_children",
      toolCallId: "call-1",
    })
    const messages = db.listDocumentAgentMessages(session.id)
    expect(messages.map(message => message.kind)).toEqual(["tool-call", "tool-result"])
    expect(messages[0]).toMatchObject({
      stepIndex: 0,
      role: "assistant",
      toolName: "list_children",
      toolCallId: "call-1",
    })
    expect(messages[1].content).toMatchObject({ truncated: true, originalCharacters: 300_011 })
    expect(db.createDocumentReadSession(upload.snapshotId).id).not.toBe(session.id)
    db.close()
  })
})
