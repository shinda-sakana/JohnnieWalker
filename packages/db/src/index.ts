import Database from "better-sqlite3"
import { createHash, randomUUID } from "node:crypto"
import type { FeedbackPatch, KnowledgeCard, PageInput, Settings } from "@browser-distill/shared"

type CardDraft = Omit<KnowledgeCard, "id" | "favorite" | "preference" | "createdAt">
export type StoredCard = KnowledgeCard & { id: string }
type FeedbackEvent = {
  id: number
  cardTitle: string
  signal: "like" | "dislike" | "favorite" | "unfavorite"
  createdAt: number
}
export type SkillFiles = Record<string, string>
export type DomainSkillVersion = {
  id: string
  skillId: string
  parentVersionId: string | null
  files: SkillFiles
  contentHash: string
  sourceUrl: string
  changeSummary: string
  createdAt: number
}
export type DomainSkill = {
  id: string
  domain: string
  slug: string
  name: string
  summary: string
  currentVersionId: string
  currentVersion: DomainSkillVersion
  versions: DomainSkillVersion[]
}

export class DistillDatabase {
  constructor(private readonly sqlite: Database.Database) {
    this.sqlite.pragma("foreign_keys = ON")
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, content TEXT NOT NULL, description TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES pages(id), status TEXT NOT NULL, error TEXT, created_at INTEGER NOT NULL, completed_at INTEGER);
      CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES jobs(id), title TEXT NOT NULL, summary TEXT NOT NULL, key_points TEXT NOT NULL, tags TEXT NOT NULL, source_context TEXT, favorite INTEGER NOT NULL DEFAULT 0, preference TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback_events (id INTEGER PRIMARY KEY AUTOINCREMENT, card_id TEXT NOT NULL REFERENCES cards(id), card_title TEXT NOT NULL, signal TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS skills (id TEXT PRIMARY KEY, name TEXT NOT NULL, enabled INTEGER NOT NULL, active_version_id TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS skill_versions (id TEXT PRIMARY KEY, skill_id TEXT NOT NULL REFERENCES skills(id), content TEXT NOT NULL, rationale TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, trigger TEXT NOT NULL, status TEXT NOT NULL, feedback_after INTEGER NOT NULL, feedback_through INTEGER NOT NULL, error TEXT, created_at INTEGER NOT NULL, completed_at INTEGER);
      CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), auto_review_enabled INTEGER NOT NULL, review_interval_minutes INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS domain_skills (id TEXT PRIMARY KEY, domain TEXT NOT NULL, slug TEXT NOT NULL, name TEXT NOT NULL, summary TEXT NOT NULL, current_version_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(domain,slug));
      CREATE TABLE IF NOT EXISTS domain_skill_versions (id TEXT PRIMARY KEY, skill_id TEXT NOT NULL REFERENCES domain_skills(id), parent_version_id TEXT, files_json TEXT NOT NULL, content_hash TEXT NOT NULL, source_url TEXT NOT NULL, change_summary TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS domain_distill_runs (id TEXT PRIMARY KEY, domain TEXT NOT NULL, source_url TEXT NOT NULL, decisions_json TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
      INSERT OR IGNORE INTO settings VALUES (1, 1, 60);
    `)
  }

  close() {
    this.sqlite.close()
  }
  createJob(page: PageInput) {
    const pageId = randomUUID(),
      id = randomUUID(),
      now = Date.now()
    this.sqlite
      .prepare("INSERT INTO pages VALUES (?, ?, ?, ?, ?, ?)")
      .run(pageId, page.title, page.url, page.content, page.description ?? null, now)
    this.sqlite
      .prepare("INSERT INTO jobs (id,page_id,status,created_at) VALUES (?,?,?,?)")
      .run(id, pageId, "running", now)
    return { id, pageId, status: "running" as const }
  }
  failJob(id: string, error: string) {
    this.sqlite
      .prepare("UPDATE jobs SET status='failed', error=?, completed_at=? WHERE id=?")
      .run(error, Date.now(), id)
  }
  completeJob(jobId: string, drafts: CardDraft[]): StoredCard[] {
    const insert = this.sqlite.prepare(
      "INSERT INTO cards (id,job_id,title,summary,key_points,tags,source_context,created_at) VALUES (?,?,?,?,?,?,?,?)",
    )
    const cards = drafts.map(draft => ({
      ...draft,
      id: randomUUID(),
      favorite: false,
      preference: null,
      createdAt: new Date().toISOString(),
    }))
    this.sqlite.transaction(() => {
      for (const card of cards)
        insert.run(
          card.id,
          jobId,
          card.title,
          card.summary,
          JSON.stringify(card.keyPoints),
          JSON.stringify(card.tags),
          card.sourceContext ?? null,
          Date.parse(card.createdAt!),
        )
      this.sqlite
        .prepare("UPDATE jobs SET status='succeeded', completed_at=? WHERE id=?")
        .run(Date.now(), jobId)
    })()
    return cards as StoredCard[]
  }
  listCards(): StoredCard[] {
    return (this.sqlite.prepare("SELECT * FROM cards ORDER BY created_at DESC").all() as any[]).map(
      row => ({
        id: row.id,
        title: row.title,
        summary: row.summary,
        keyPoints: JSON.parse(row.key_points),
        tags: JSON.parse(row.tags),
        sourceContext: row.source_context ?? undefined,
        favorite: Boolean(row.favorite),
        preference: row.preference,
        createdAt: new Date(row.created_at).toISOString(),
      }),
    )
  }
  updateFeedback(cardId: string, patch: FeedbackPatch) {
    const row = this.sqlite.prepare("SELECT * FROM cards WHERE id=?").get(cardId) as any
    if (!row) throw new Error("Card not found")
    const favorite = patch.favorite ?? Boolean(row.favorite),
      preference = patch.preference === undefined ? row.preference : patch.preference
    const events: string[] = []
    if (patch.preference !== undefined && patch.preference !== row.preference && patch.preference)
      events.push(patch.preference)
    if (patch.favorite !== undefined && Number(patch.favorite) !== row.favorite)
      events.push(patch.favorite ? "favorite" : "unfavorite")
    this.sqlite.transaction(() => {
      this.sqlite
        .prepare("UPDATE cards SET favorite=?, preference=? WHERE id=?")
        .run(favorite ? 1 : 0, preference, cardId)
      const stmt = this.sqlite.prepare(
        "INSERT INTO feedback_events (card_id,card_title,signal,created_at) VALUES (?,?,?,?)",
      )
      for (const signal of events) stmt.run(cardId, row.title, signal, Date.now())
    })()
    return this.listCards().find(card => card.id === cardId)!
  }
  getFeedbackSince(id: number): FeedbackEvent[] {
    return this.sqlite
      .prepare(
        "SELECT id, card_title cardTitle, signal, created_at createdAt FROM feedback_events WHERE id>? ORDER BY id",
      )
      .all(id) as FeedbackEvent[]
  }
  getSettings(): Settings {
    const r = this.sqlite.prepare("SELECT * FROM settings WHERE id=1").get() as any
    return {
      autoReviewEnabled: Boolean(r.auto_review_enabled),
      reviewIntervalMinutes: r.review_interval_minutes,
    }
  }
  updateSettings(settings: Settings) {
    this.sqlite
      .prepare("UPDATE settings SET auto_review_enabled=?, review_interval_minutes=? WHERE id=1")
      .run(settings.autoReviewEnabled ? 1 : 0, settings.reviewIntervalMinutes)
    return settings
  }
  createSkill(name: string, content: string, enabled = true, rationale = "manual") {
    const id = randomUUID(),
      versionId = randomUUID(),
      now = Date.now()
    this.sqlite.transaction(() => {
      this.sqlite
        .prepare("INSERT INTO skills VALUES (?,?,?,?,?)")
        .run(id, name, enabled ? 1 : 0, versionId, now)
      this.sqlite
        .prepare("INSERT INTO skill_versions VALUES (?,?,?,?,?)")
        .run(versionId, id, content, rationale, now)
    })()
    return this.listSkills().find(s => s.id === id)!
  }
  addSkillVersion(skillId: string, content: string, rationale: string) {
    const id = randomUUID()
    this.sqlite.transaction(() => {
      this.sqlite
        .prepare("INSERT INTO skill_versions VALUES (?,?,?,?,?)")
        .run(id, skillId, content, rationale, Date.now())
      this.sqlite.prepare("UPDATE skills SET active_version_id=? WHERE id=?").run(id, skillId)
    })()
    return id
  }
  setSkillEnabled(id: string, enabled: boolean) {
    this.sqlite.prepare("UPDATE skills SET enabled=? WHERE id=?").run(enabled ? 1 : 0, id)
  }
  listSkills() {
    const skills = this.sqlite.prepare("SELECT * FROM skills ORDER BY created_at").all() as any[]
    const versions = this.sqlite
      .prepare("SELECT * FROM skill_versions ORDER BY created_at DESC")
      .all() as any[]
    return skills.map(s => ({
      id: s.id,
      name: s.name,
      enabled: Boolean(s.enabled),
      activeVersionId: s.active_version_id,
      versions: versions
        .filter(v => v.skill_id === s.id)
        .map(v => ({
          id: v.id,
          content: v.content,
          rationale: v.rationale,
          createdAt: v.created_at,
        })),
    }))
  }
  activeSkills() {
    return this.listSkills()
      .filter(s => s.enabled)
      .map(s => ({
        name: s.name,
        content: s.versions.find(v => v.id === s.activeVersionId)?.content ?? "",
      }))
  }
  lastSuccessfulFeedbackId() {
    const r = this.sqlite
      .prepare("SELECT MAX(feedback_through) value FROM reviews WHERE status='succeeded'")
      .get() as any
    return r.value ?? 0
  }
  createReview(trigger: "manual" | "scheduled", after: number, through: number) {
    const id = randomUUID()
    this.sqlite
      .prepare(
        "INSERT INTO reviews (id,trigger,status,feedback_after,feedback_through,created_at) VALUES (?,?,?,?,?,?)",
      )
      .run(id, trigger, "running", after, through, Date.now())
    return id
  }
  finishReview(id: string, status: "succeeded" | "skipped" | "failed", error?: string) {
    this.sqlite
      .prepare("UPDATE reviews SET status=?,error=?,completed_at=? WHERE id=?")
      .run(status, error ?? null, Date.now(), id)
  }
  listReviews() {
    return this.sqlite.prepare("SELECT * FROM reviews ORDER BY created_at DESC").all()
  }

  private mapDomainVersion(row: any): DomainSkillVersion {
    return {
      id: row.id,
      skillId: row.skill_id,
      parentVersionId: row.parent_version_id,
      files: JSON.parse(row.files_json),
      contentHash: row.content_hash,
      sourceUrl: row.source_url,
      changeSummary: row.change_summary,
      createdAt: row.created_at,
    }
  }
  listDomainSkills(domain?: string): DomainSkill[] {
    const skills = (
      domain
        ? this.sqlite
            .prepare("SELECT * FROM domain_skills WHERE domain=? ORDER BY updated_at DESC")
            .all(domain)
        : this.sqlite.prepare("SELECT * FROM domain_skills ORDER BY domain,updated_at DESC").all()
    ) as any[]
    const versions = this.sqlite
      .prepare("SELECT * FROM domain_skill_versions ORDER BY created_at DESC")
      .all() as any[]
    return skills.map(skill => {
      const mapped = versions
        .filter(v => v.skill_id === skill.id)
        .map(v => this.mapDomainVersion(v))
      return {
        id: skill.id,
        domain: skill.domain,
        slug: skill.slug,
        name: skill.name,
        summary: skill.summary,
        currentVersionId: skill.current_version_id,
        currentVersion: mapped.find(v => v.id === skill.current_version_id)!,
        versions: mapped,
      }
    })
  }
  getDomainSkill(domain: string, slug: string) {
    return this.listDomainSkills(domain).find(skill => skill.slug === slug)
  }
  getDomainSkillById(id: string) {
    return this.listDomainSkills().find(skill => skill.id === id)
  }
  getDomainSkillVersion(skillId: string, versionId: string) {
    const row = this.sqlite
      .prepare("SELECT * FROM domain_skill_versions WHERE skill_id=? AND id=?")
      .get(skillId, versionId) as any
    return row ? this.mapDomainVersion(row) : undefined
  }
  applyDomainSkillVersion(input: {
    domain: string
    slug: string
    name: string
    summary: string
    files: SkillFiles
    sourceUrl: string
    changeSummary: string
  }) {
    const canonical = JSON.stringify(
        Object.fromEntries(Object.entries(input.files).sort(([a], [b]) => a.localeCompare(b))),
      ),
      hash = createHash("sha256").update(canonical).digest("hex"),
      now = Date.now()
    let skill = this.getDomainSkill(input.domain, input.slug)
    if (skill?.currentVersion.contentHash === hash) {
      this.recordDomainDistillRun(
        input.domain,
        input.sourceUrl,
        [{ operation: "unchanged", slug: input.slug }],
        "succeeded",
      )
      return { skill, changed: false as const, version: undefined }
    }
    const skillId = skill?.id ?? randomUUID(),
      versionId = randomUUID(),
      parent = skill?.currentVersionId ?? null
    this.sqlite.transaction(() => {
      if (!skill)
        this.sqlite
          .prepare("INSERT INTO domain_skills VALUES (?,?,?,?,?,?,?,?)")
          .run(skillId, input.domain, input.slug, input.name, input.summary, versionId, now, now)
      this.sqlite
        .prepare("INSERT INTO domain_skill_versions VALUES (?,?,?,?,?,?,?,?)")
        .run(versionId, skillId, parent, canonical, hash, input.sourceUrl, input.changeSummary, now)
      this.sqlite
        .prepare(
          "UPDATE domain_skills SET name=?,summary=?,current_version_id=?,updated_at=? WHERE id=?",
        )
        .run(input.name, input.summary, versionId, now, skillId)
    })()
    skill = this.getDomainSkill(input.domain, input.slug)!
    return { skill, changed: true as const, version: skill.currentVersion }
  }
  restoreDomainSkillVersion(skillId: string, versionId: string) {
    const skill = this.getDomainSkillById(skillId),
      version = this.getDomainSkillVersion(skillId, versionId)
    if (!skill || !version) throw new Error("Domain skill version not found")
    return this.applyDomainSkillVersion({
      domain: skill.domain,
      slug: skill.slug,
      name: skill.name,
      summary: skill.summary,
      files: version.files,
      sourceUrl: version.sourceUrl,
      changeSummary: `Restored version ${versionId}`,
    })
  }
  recordDomainDistillRun(domain: string, sourceUrl: string, decisions: unknown, status: string) {
    const id = randomUUID()
    this.sqlite
      .prepare("INSERT INTO domain_distill_runs VALUES (?,?,?,?,?,?)")
      .run(id, domain, sourceUrl, JSON.stringify(decisions), status, Date.now())
    return id
  }
}

export function createDatabase(path: string) {
  return new DistillDatabase(new Database(path))
}
