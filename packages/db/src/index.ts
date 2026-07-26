import Database from "better-sqlite3"
import { createHash, randomUUID } from "node:crypto"
import { brotliCompressSync, brotliDecompressSync } from "node:zlib"
import type {
  CardSettings,
  FeedbackPatch,
  KnowledgeCard,
  KnowledgeCardVersion,
  PageInput,
  Settings,
  WritingResearch,
  WritingTask,
  WritingTaskCreate,
  WritingTaskEvent,
  WritingTaskStatus,
} from "@browser-distill/shared"
import { writingTaskCreateSchema, writingTaskSchema } from "@browser-distill/shared"
export * from "./knowledge-retrieval"
import {
  chunkKnowledgeSkill,
  KnowledgeRetriever,
  type CardCandidate,
  type KnowledgeCandidate,
} from "./knowledge-retrieval"

function keywordTerms(values: string[]) {
  return [
    ...new Set(
      values.map(value => value.normalize("NFKC").trim().toLocaleLowerCase()).filter(Boolean),
    ),
  ]
}

function keywordDistance(text: string, terms: string[]) {
  const normalized = text.normalize("NFKC").toLocaleLowerCase()
  const matched = terms.filter(term => normalized.includes(term)).length
  return matched ? 1 - matched / terms.length : undefined
}

type CardDraft = Omit<KnowledgeCard, "id" | "favorite" | "createdAt">
export type StoredCard = KnowledgeCard & { id: string }
export type KnowledgeSkillQueueItem = {
  skillId: string
  targetVersionId: string | null
  operation: "upsert" | "delete"
  status: "pending" | "processing" | "retry_wait"
  generation: number
  attempts: number
  nextAttemptAt: number | null
  lastError: string | null
  leaseToken: string | null
  leaseGeneration: number | null
  leaseExpiresAt: number | null
  createdAt: number
  updatedAt: number
}
export type KnowledgeSkillLease = Omit<
  KnowledgeSkillQueueItem,
  "status" | "leaseToken" | "leaseGeneration" | "leaseExpiresAt"
> & {
  status: "processing"
  leaseToken: string
  leaseGeneration: number
  leaseExpiresAt: number
}
export type CardWorkerMutation =
  | {
      operation: "create"
      card: CardDraft
      changeReason: string
      sources: Array<{ skillId: string; skillVersionId: string }>
      embedding?: { model: string; vector: number[] }
    }
  | {
      operation: "revise"
      cardId: string
      expectedVersionId: string
      card: CardDraft
      changeReason: string
      sources: Array<{ skillId: string; skillVersionId: string }>
      embedding?: { model: string; vector: number[] }
    }
  | {
      operation: "archive"
      cardId: string
      expectedVersionId: string
      triggerSkillId: string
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
export type DomainSkillMutationOperation =
  | {
      operation: "create"
      slug: string
      name: string
      summary: string
      files: SkillFiles
      changeSummary: string
    }
  | {
      operation: "update"
      skillId: string
      slug?: string
      name?: string
      summary?: string
      files: SkillFiles
      changeSummary: string
    }
  | { operation: "unchanged"; skillId?: string; slug?: string; changeSummary: string }
  | { operation: "delete"; skillId: string; changeSummary: string }
export type DomainSkillMutationResult = {
  operation: DomainSkillMutationOperation["operation"]
  changed: boolean
  skill?: DomainSkill
  version?: DomainSkillVersion
  previousFiles?: SkillFiles
}
export type DocumentReadStatus = "queued" | "reading" | "distilling" | "succeeded" | "failed"
export type DocumentReadSession = {
  id: string
  snapshotId: string
  status: DocumentReadStatus
  phase: string
  toolCalls: number
  characters: number
  error?: string
  finalContext?: unknown
  result?: unknown
  createdAt: number
  updatedAt: number
  completedAt?: number
}
export type AgentMessage = {
  id: number
  sessionId: string
  stepIndex: number
  role: "system" | "user" | "assistant" | "tool"
  kind: "prompt" | "model-text" | "tool-call" | "tool-result" | "completion" | "error"
  content: unknown
  toolName?: string
  toolCallId?: string
  createdAt: number
}

export type StoredWritingTaskEvent = {
  taskId: string
  sequence: number
  event: WritingTaskEvent
  createdAt: number
}

export type WritingTaskUpdate = Partial<
  Pick<
    WritingTask,
    | "status"
    | "research"
    | "draft"
    | "editedText"
    | "insertable"
    | "anchorConsumed"
    | "error"
    | "completedAt"
  >
>

export function normalizeWritingPageUrl(value: string) {
  const url = new URL(value)
  url.hash = ""
  url.search = ""
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, "")
  return url.toString()
}

const AGENT_MESSAGE_LIMIT = 256 * 1024

function serializeAgentContent(content: unknown) {
  const serialized = JSON.stringify(content)
  if (serialized.length <= AGENT_MESSAGE_LIMIT) return serialized
  return JSON.stringify({
    truncated: true,
    originalCharacters: serialized.length,
    preview: serialized.slice(0, AGENT_MESSAGE_LIMIT),
  })
}

export class DistillDatabase {
  readonly knowledgeRetriever: KnowledgeRetriever

  constructor(private readonly sqlite: Database.Database) {
    this.sqlite.pragma("foreign_keys = ON")
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, content TEXT NOT NULL, description TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, page_id TEXT NOT NULL REFERENCES pages(id), status TEXT NOT NULL, error TEXT, created_at INTEGER NOT NULL, completed_at INTEGER);
      CREATE TABLE IF NOT EXISTS cards (id TEXT PRIMARY KEY, job_id TEXT REFERENCES jobs(id), title TEXT NOT NULL, summary TEXT NOT NULL, key_points TEXT NOT NULL, tags TEXT NOT NULL, source_context TEXT, favorite INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS skills (id TEXT PRIMARY KEY, name TEXT NOT NULL, enabled INTEGER NOT NULL, active_version_id TEXT, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS skill_versions (id TEXT PRIMARY KEY, skill_id TEXT NOT NULL REFERENCES skills(id), content TEXT NOT NULL, rationale TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), card_similarity_threshold REAL NOT NULL DEFAULT 0.82, card_similarity_top_k INTEGER NOT NULL DEFAULT 5);
      CREATE TABLE IF NOT EXISTS domain_skills (id TEXT PRIMARY KEY, domain TEXT NOT NULL, slug TEXT NOT NULL, name TEXT NOT NULL, summary TEXT NOT NULL, current_version_id TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(domain,slug));
      CREATE TABLE IF NOT EXISTS domain_skill_versions (id TEXT PRIMARY KEY, skill_id TEXT NOT NULL REFERENCES domain_skills(id), parent_version_id TEXT, files_json TEXT NOT NULL, content_hash TEXT NOT NULL, source_url TEXT NOT NULL, change_summary TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS domain_distill_runs (id TEXT PRIMARY KEY, domain TEXT NOT NULL, source_url TEXT NOT NULL, decisions_json TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS document_snapshots (id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL, status TEXT NOT NULL, expected_size INTEGER NOT NULL, chunk_size INTEGER NOT NULL, content_hash TEXT, compressed_data BLOB, created_at INTEGER NOT NULL, completed_at INTEGER);
      CREATE TABLE IF NOT EXISTS document_snapshot_chunks (snapshot_id TEXT NOT NULL REFERENCES document_snapshots(id) ON DELETE CASCADE, chunk_index INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(snapshot_id,chunk_index));
      CREATE TABLE IF NOT EXISTS document_read_sessions (id TEXT PRIMARY KEY, snapshot_id TEXT NOT NULL REFERENCES document_snapshots(id), status TEXT NOT NULL, phase TEXT NOT NULL, tool_calls INTEGER NOT NULL DEFAULT 0, characters INTEGER NOT NULL DEFAULT 0, error TEXT, final_context_json TEXT, result_json TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, completed_at INTEGER);
      CREATE TABLE IF NOT EXISTS document_read_events (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL REFERENCES document_read_sessions(id), type TEXT NOT NULL, input_json TEXT NOT NULL, output_summary TEXT NOT NULL, node_ids_json TEXT NOT NULL, characters INTEGER NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS document_agent_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL REFERENCES document_read_sessions(id), step_index INTEGER NOT NULL, role TEXT NOT NULL, kind TEXT NOT NULL, content_json TEXT NOT NULL, tool_name TEXT, tool_call_id TEXT, created_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS document_read_sessions_snapshot_idx ON document_read_sessions(snapshot_id,created_at);
      CREATE INDEX IF NOT EXISTS document_read_events_session_idx ON document_read_events(session_id,id);
      CREATE INDEX IF NOT EXISTS document_agent_messages_session_idx ON document_agent_messages(session_id,id);
      CREATE TABLE IF NOT EXISTS writing_tasks (
        id TEXT PRIMARY KEY,
        page_url TEXT NOT NULL,
        normalized_page_url TEXT NOT NULL,
        page_title TEXT NOT NULL,
        originating_tab_id INTEGER NOT NULL,
        requirement TEXT NOT NULL,
        status TEXT NOT NULL,
        anchor_json TEXT NOT NULL,
        document_context_json TEXT NOT NULL,
        research_json TEXT NOT NULL,
        draft TEXT NOT NULL DEFAULT '',
        edited_text TEXT NOT NULL DEFAULT '',
        insertable INTEGER NOT NULL DEFAULT 0,
        anchor_consumed INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        completed_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS writing_tasks_url_idx ON writing_tasks(normalized_page_url,created_at DESC);
      CREATE INDEX IF NOT EXISTS writing_tasks_tab_status_idx ON writing_tasks(originating_tab_id,status);
      CREATE TABLE IF NOT EXISTS writing_task_attempts (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES writing_tasks(id) ON DELETE CASCADE,
        attempt_number INTEGER NOT NULL,
        status TEXT NOT NULL,
        error TEXT,
        created_at INTEGER NOT NULL,
        completed_at INTEGER,
        UNIQUE(task_id,attempt_number)
      );
      CREATE TABLE IF NOT EXISTS writing_task_events (
        task_id TEXT NOT NULL REFERENCES writing_tasks(id) ON DELETE CASCADE,
        sequence INTEGER NOT NULL,
        event_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY(task_id,sequence)
      );
      CREATE TABLE IF NOT EXISTS writing_task_sources (
        task_id TEXT NOT NULL REFERENCES writing_tasks(id) ON DELETE CASCADE,
        skill_id TEXT NOT NULL,
        version_id TEXT NOT NULL,
        name TEXT NOT NULL,
        files_json TEXT NOT NULL,
        PRIMARY KEY(task_id,skill_id,version_id)
      );
      INSERT OR IGNORE INTO settings (id) VALUES (1);
    `)
    this.ensureColumn("cards", "current_version_id", "TEXT")
    this.ensureColumn("cards", "archived_at", "INTEGER")
    this.migrateFeedbackSchema()
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS knowledge_card_versions (
        id TEXT PRIMARY KEY,
        card_id TEXT NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
        parent_version_id TEXT REFERENCES knowledge_card_versions(id),
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        key_points TEXT NOT NULL,
        tags TEXT NOT NULL,
        source_context TEXT,
        change_reason TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS knowledge_card_versions_card_idx ON knowledge_card_versions(card_id,created_at);
      CREATE UNIQUE INDEX IF NOT EXISTS knowledge_card_versions_root_idx ON knowledge_card_versions(card_id) WHERE parent_version_id IS NULL;
      CREATE TABLE IF NOT EXISTS knowledge_card_skill_sources (
        card_version_id TEXT NOT NULL REFERENCES knowledge_card_versions(id) ON DELETE CASCADE,
        skill_id TEXT NOT NULL,
        skill_version_id TEXT NOT NULL,
        PRIMARY KEY(card_version_id,skill_version_id)
      );
      CREATE TABLE IF NOT EXISTS knowledge_skill_queue (
        skill_id TEXT PRIMARY KEY,
        target_version_id TEXT,
        operation TEXT NOT NULL CHECK(operation IN ('upsert','delete')),
        status TEXT NOT NULL CHECK(status IN ('pending','processing','retry_wait')),
        generation INTEGER NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_at INTEGER,
        last_error TEXT,
        lease_expires_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS knowledge_skill_queue_ready_idx ON knowledge_skill_queue(status,next_attempt_at,updated_at);
      CREATE TABLE IF NOT EXISTS knowledge_embedding_metadata (
        source_type TEXT NOT NULL,
        source_id TEXT NOT NULL,
        source_version_id TEXT NOT NULL,
        source_path TEXT NOT NULL DEFAULT '',
        chunk_index INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT NOT NULL,
        embedding_model TEXT NOT NULL,
        dimensions INTEGER NOT NULL,
        stale INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY(source_type,source_id,source_version_id,source_path,chunk_index)
      );
    `)
    this.ensureColumn("knowledge_skill_queue", "lease_token", "TEXT")
    this.ensureColumn("knowledge_skill_queue", "lease_generation", "INTEGER")
    this.migrateNullableCardJobId()
    this.migrateLegacyCardVersions()
    this.knowledgeRetriever = new KnowledgeRetriever(this.sqlite)
  }

  private ensureColumn(table: string, column: string, definition: string) {
    const columns = this.sqlite.pragma(`table_info(${table})`) as Array<{ name: string }>
    if (!columns.some(item => item.name === column))
      this.sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
  }

  private migrateFeedbackSchema() {
    const cardColumns = this.sqlite.pragma("table_info(cards)") as Array<{ name: string }>
    const settingsColumns = this.sqlite.pragma("table_info(settings)") as Array<{ name: string }>
    const hasPreference = cardColumns.some(column => column.name === "preference")
    const hasReviewSettings = settingsColumns.some(column => column.name === "auto_review_enabled")
    this.sqlite.pragma("foreign_keys = OFF")
    try {
      this.sqlite.transaction(() => {
        this.sqlite.exec("DROP TABLE IF EXISTS feedback_events; DROP TABLE IF EXISTS reviews;")
        if (hasPreference)
          this.sqlite.exec(`
            CREATE TABLE cards_without_preference (
              id TEXT PRIMARY KEY, job_id TEXT REFERENCES jobs(id), title TEXT NOT NULL,
              summary TEXT NOT NULL, key_points TEXT NOT NULL, tags TEXT NOT NULL,
              source_context TEXT, favorite INTEGER NOT NULL DEFAULT 0,
              created_at INTEGER NOT NULL, current_version_id TEXT, archived_at INTEGER
            );
            INSERT INTO cards_without_preference
              SELECT id,job_id,title,summary,key_points,tags,source_context,favorite,created_at,current_version_id,archived_at FROM cards;
            DROP TABLE cards;
            ALTER TABLE cards_without_preference RENAME TO cards;
          `)
        if (hasReviewSettings)
          this.sqlite.exec(`
            CREATE TABLE settings_without_review (
              id INTEGER PRIMARY KEY CHECK(id=1),
              card_similarity_threshold REAL NOT NULL DEFAULT 0.82,
              card_similarity_top_k INTEGER NOT NULL DEFAULT 5
            );
            INSERT INTO settings_without_review
              SELECT id,card_similarity_threshold,card_similarity_top_k FROM settings;
            DROP TABLE settings;
            ALTER TABLE settings_without_review RENAME TO settings;
          `)
      })()
    } finally {
      this.sqlite.pragma("foreign_keys = ON")
    }
    const violations = this.sqlite.pragma("foreign_key_check") as unknown[]
    if (violations.length) throw new Error("Feedback schema migration violated foreign keys")
  }

  private migrateNullableCardJobId() {
    const job = (
      this.sqlite.pragma("table_info(cards)") as Array<{ name: string; notnull: number }>
    ).find(column => column.name === "job_id")
    if (!job?.notnull) return
    this.sqlite.pragma("foreign_keys = OFF")
    try {
      this.sqlite.transaction(() => {
        this.sqlite.exec(`
          CREATE TABLE cards_nullable_job (
            id TEXT PRIMARY KEY, job_id TEXT REFERENCES jobs(id), title TEXT NOT NULL,
            summary TEXT NOT NULL, key_points TEXT NOT NULL, tags TEXT NOT NULL,
            source_context TEXT, favorite INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL, current_version_id TEXT, archived_at INTEGER
          );
          INSERT INTO cards_nullable_job SELECT id,job_id,title,summary,key_points,tags,source_context,favorite,created_at,current_version_id,archived_at FROM cards;
          DROP TABLE cards;
          ALTER TABLE cards_nullable_job RENAME TO cards;
        `)
      })()
    } finally {
      this.sqlite.pragma("foreign_keys = ON")
    }
    const violation = this.sqlite.pragma("foreign_key_check") as unknown[]
    if (violation.length) throw new Error("Card job migration violated foreign keys")
  }

  private migrateLegacyCardVersions() {
    const rows = this.sqlite
      .prepare("SELECT * FROM cards WHERE current_version_id IS NULL")
      .all() as any[]
    const findRoot = this.sqlite.prepare(
      "SELECT id FROM knowledge_card_versions WHERE card_id=? AND parent_version_id IS NULL",
    )
    const insert = this.sqlite.prepare(
      "INSERT INTO knowledge_card_versions (id,card_id,parent_version_id,title,summary,key_points,tags,source_context,change_reason,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )
    const point = this.sqlite.prepare("UPDATE cards SET current_version_id=? WHERE id=?")
    this.sqlite.transaction(() => {
      for (const row of rows) {
        const existing = findRoot.get(row.id) as { id: string } | undefined
        const versionId = existing?.id ?? randomUUID()
        if (!existing)
          insert.run(
            versionId,
            row.id,
            null,
            row.title,
            row.summary,
            row.key_points,
            row.tags,
            row.source_context,
            "legacy migration",
            row.created_at,
          )
        point.run(versionId, row.id)
      }
    })()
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
      .prepare(
        "UPDATE jobs SET status='failed', error=?, completed_at=? WHERE id=? AND status='running'",
      )
      .run(error, Date.now(), id)
  }
  completeJob(jobId: string, drafts: CardDraft[]): StoredCard[] {
    const insert = this.sqlite.prepare(
      "INSERT INTO cards (id,job_id,title,summary,key_points,tags,source_context,created_at) VALUES (?,?,?,?,?,?,?,?)",
    )
    const insertVersion = this.sqlite.prepare(
      "INSERT INTO knowledge_card_versions (id,card_id,parent_version_id,title,summary,key_points,tags,source_context,change_reason,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    )
    const pointToVersion = this.sqlite.prepare("UPDATE cards SET current_version_id=? WHERE id=?")
    const cards = drafts.map(draft => ({
      ...draft,
      id: randomUUID(),
      favorite: false,
      createdAt: new Date().toISOString(),
    }))
    this.sqlite.transaction(() => {
      for (const card of cards) {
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
        const versionId = randomUUID()
        insertVersion.run(
          versionId,
          card.id,
          null,
          card.title,
          card.summary,
          JSON.stringify(card.keyPoints),
          JSON.stringify(card.tags),
          card.sourceContext ?? null,
          "initial distillation",
          Date.parse(card.createdAt!),
        )
        pointToVersion.run(versionId, card.id)
      }
      this.sqlite
        .prepare("UPDATE jobs SET status='succeeded', completed_at=? WHERE id=?")
        .run(Date.now(), jobId)
    })()
    return cards as StoredCard[]
  }
  listCards(): StoredCard[] {
    return (
      this.sqlite
        .prepare(
          `SELECT c.*,v.id version_id,v.title version_title,v.summary version_summary,v.key_points version_key_points,
             v.tags version_tags,v.source_context version_source_context
           FROM cards c LEFT JOIN knowledge_card_versions v ON v.id=c.current_version_id
           WHERE c.archived_at IS NULL ORDER BY c.created_at DESC`,
        )
        .all() as any[]
    ).map(row => ({
      id: row.id,
      title: row.version_title ?? row.title,
      summary: row.version_summary ?? row.summary,
      keyPoints: JSON.parse(row.version_key_points ?? row.key_points),
      tags: JSON.parse(row.version_tags ?? row.tags),
      sourceContext:
        row.version_id === null
          ? (row.source_context ?? undefined)
          : (row.version_source_context ?? undefined),
      favorite: Boolean(row.favorite),
      createdAt: new Date(row.created_at).toISOString(),
    }))
  }
  findCardsByKeywords(values: string[], options: { topK?: number } = {}): CardCandidate[] {
    const terms = keywordTerms(values)
    const topK = options.topK ?? 5
    if (!terms.length) return []
    if (!Number.isInteger(topK) || topK < 1 || topK > 50)
      throw new Error("Top-K must be an integer between 1 and 50")
    return this.listCards()
      .flatMap(card => {
        const version = this.listCardVersions(card.id).at(-1)
        if (!version) return []
        const text = [card.title, card.summary, ...card.keyPoints, ...card.tags].join("\n")
        const distance = keywordDistance(text, terms)
        if (distance === undefined) return []
        return [
          {
            cardId: card.id,
            versionId: version.id,
            domain: this.listCardSources(card.id)[0]?.domain ?? "",
            text,
            distance,
          },
        ]
      })
      .sort(
        (left, right) => left.distance - right.distance || left.cardId.localeCompare(right.cardId),
      )
      .slice(0, topK)
  }

  findKnowledgeByKeywords(
    values: string[],
    options: { topK?: number; excludeSkillId?: string } = {},
  ): KnowledgeCandidate[] {
    const terms = keywordTerms(values)
    const topK = options.topK ?? 5
    if (!terms.length) return []
    if (!Number.isInteger(topK) || topK < 1 || topK > 50)
      throw new Error("Top-K must be an integer between 1 and 50")
    return this.listDomainSkills()
      .filter(skill => skill.id !== options.excludeSkillId)
      .flatMap(skill =>
        chunkKnowledgeSkill(skill.currentVersion).flatMap(chunk => {
          const distance = keywordDistance(chunk.text, terms)
          return distance === undefined
            ? []
            : [
                {
                  chunkId: chunk.id,
                  skillId: chunk.skillId,
                  versionId: chunk.versionId,
                  path: chunk.path,
                  text: chunk.text,
                  distance,
                },
              ]
        }),
      )
      .sort(
        (left, right) =>
          left.distance - right.distance || left.chunkId.localeCompare(right.chunkId),
      )
      .slice(0, topK)
  }
  listCardVersions(cardId: string): KnowledgeCardVersion[] {
    return (
      this.sqlite
        .prepare("SELECT * FROM knowledge_card_versions WHERE card_id=? ORDER BY created_at,id")
        .all(cardId) as any[]
    ).map(row => ({
      id: row.id,
      cardId: row.card_id,
      parentVersionId: row.parent_version_id,
      title: row.title,
      summary: row.summary,
      keyPoints: JSON.parse(row.key_points),
      tags: JSON.parse(row.tags),
      sourceContext: row.source_context ?? undefined,
      changeReason: row.change_reason,
      createdAt: new Date(row.created_at).toISOString(),
    }))
  }
  listCardSources(cardId: string) {
    return this.sqlite
      .prepare(
        `SELECT s.skill_id skillId,s.skill_version_id skillVersionId,d.name,d.domain
         FROM cards c JOIN knowledge_card_skill_sources s ON s.card_version_id=c.current_version_id
         JOIN domain_skills d ON d.id=s.skill_id WHERE c.id=? ORDER BY s.skill_id,s.skill_version_id`,
      )
      .all(cardId) as Array<{
      skillId: string
      skillVersionId: string
      name: string
      domain: string
    }>
  }
  addKnowledgeCardVersion(
    cardId: string,
    version: Omit<KnowledgeCardVersion, "id" | "cardId" | "parentVersionId" | "createdAt">,
  ) {
    const card = this.sqlite
      .prepare("SELECT current_version_id FROM cards WHERE id=?")
      .get(cardId) as any
    if (!card) throw new Error("Card not found")
    const id = randomUUID(),
      now = Date.now()
    this.sqlite.transaction(() => {
      this.sqlite
        .prepare("INSERT INTO knowledge_card_versions VALUES (?,?,?,?,?,?,?,?,?,?)")
        .run(
          id,
          cardId,
          card.current_version_id,
          version.title,
          version.summary,
          JSON.stringify(version.keyPoints),
          JSON.stringify(version.tags),
          version.sourceContext ?? null,
          version.changeReason,
          now,
        )
      this.sqlite.prepare("UPDATE cards SET current_version_id=? WHERE id=?").run(id, cardId)
    })()
    return this.listCardVersions(cardId).find(item => item.id === id)!
  }
  updateFeedback(cardId: string, patch: FeedbackPatch) {
    const row = this.sqlite.prepare("SELECT * FROM cards WHERE id=?").get(cardId) as any
    if (!row) throw new Error("Card not found")
    this.sqlite
      .prepare("UPDATE cards SET favorite=? WHERE id=?")
      .run(patch.favorite ? 1 : 0, cardId)
    return this.listCards().find(card => card.id === cardId)!
  }
  getSettings(): Settings {
    const r = this.sqlite.prepare("SELECT * FROM settings WHERE id=1").get() as any
    return {
      similarityThreshold: r.card_similarity_threshold,
      topK: r.card_similarity_top_k,
    }
  }
  updateSettings(settings: Settings) {
    this.sqlite
      .prepare(
        "UPDATE settings SET card_similarity_threshold=?, card_similarity_top_k=? WHERE id=1",
      )
      .run(settings.similarityThreshold, settings.topK)
    return settings
  }

  private mapWritingTask(row: any): WritingTask {
    return writingTaskSchema.parse({
      id: row.id,
      pageUrl: row.page_url,
      normalizedPageUrl: row.normalized_page_url,
      pageTitle: row.page_title,
      originatingTabId: row.originating_tab_id,
      requirement: row.requirement,
      status: row.status,
      anchor: JSON.parse(row.anchor_json),
      documentContext: JSON.parse(row.document_context_json),
      research: JSON.parse(row.research_json),
      draft: row.draft,
      editedText: row.edited_text,
      insertable: Boolean(row.insertable),
      anchorConsumed: Boolean(row.anchor_consumed),
      error: row.error ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      completedAt: row.completed_at ?? undefined,
    })
  }

  createWritingTask(input: WritingTaskCreate): WritingTask {
    const parsed = writingTaskCreateSchema.parse(input)
    const id = randomUUID()
    const now = Date.now()
    const research: WritingResearch = { calls: [], sources: [] }
    this.sqlite.transaction(() => {
      this.sqlite
        .prepare(
          `
        INSERT INTO writing_tasks (
          id,page_url,normalized_page_url,page_title,originating_tab_id,requirement,status,
          anchor_json,document_context_json,research_json,draft,edited_text,insertable,
          anchor_consumed,created_at,updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      `,
        )
        .run(
          id,
          parsed.pageUrl,
          normalizeWritingPageUrl(parsed.pageUrl),
          parsed.pageTitle,
          parsed.originatingTabId,
          parsed.requirement,
          "preparing",
          JSON.stringify(parsed.anchor),
          JSON.stringify(parsed.documentContext),
          JSON.stringify(research),
          "",
          "",
          0,
          0,
          now,
          now,
        )
      this.sqlite
        .prepare(
          `
        INSERT INTO writing_task_attempts (id,task_id,attempt_number,status,created_at)
        VALUES (?,?,?,?,?)
      `,
        )
        .run(randomUUID(), id, 1, "preparing", now)
    })()
    return this.getWritingTask(id)!
  }

  getWritingTask(id: string): WritingTask | undefined {
    const row = this.sqlite.prepare("SELECT * FROM writing_tasks WHERE id=?").get(id)
    return row ? this.mapWritingTask(row) : undefined
  }

  listWritingTasks(
    filters: { url?: string; status?: WritingTaskStatus; limit?: number; before?: number } = {},
  ) {
    const clauses: string[] = []
    const values: unknown[] = []
    if (filters.url) {
      clauses.push("normalized_page_url=?")
      values.push(normalizeWritingPageUrl(filters.url))
    }
    if (filters.status) {
      clauses.push("status=?")
      values.push(filters.status)
    }
    if (filters.before !== undefined) {
      clauses.push("created_at<?")
      values.push(filters.before)
    }
    values.push(Math.min(Math.max(filters.limit ?? 100, 1), 500))
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : ""
    return (
      this.sqlite
        .prepare(`SELECT * FROM writing_tasks ${where} ORDER BY created_at DESC,id DESC LIMIT ?`)
        .all(...values) as any[]
    ).map(row => this.mapWritingTask(row))
  }

  countActiveWritingTasksForTab(tabId: number) {
    const row = this.sqlite
      .prepare(
        `
      SELECT COUNT(*) count FROM writing_tasks
      WHERE originating_tab_id=? AND status IN ('preparing','researching','generating')
    `,
      )
      .get(tabId) as { count: number }
    return row.count
  }

  updateWritingTask(id: string, patch: WritingTaskUpdate): WritingTask {
    const current = this.getWritingTask(id)
    if (!current) throw new Error("Writing task not found")
    const updated = writingTaskSchema.parse({
      ...current,
      ...patch,
      error: patch.error === undefined ? current.error : patch.error,
      completedAt: patch.completedAt === undefined ? current.completedAt : patch.completedAt,
      updatedAt: Date.now(),
    })
    this.sqlite.transaction(() => {
      this.sqlite
        .prepare(
          `
        UPDATE writing_tasks SET status=?,research_json=?,draft=?,edited_text=?,insertable=?,
          anchor_consumed=?,error=?,updated_at=?,completed_at=? WHERE id=?
      `,
        )
        .run(
          updated.status,
          JSON.stringify(updated.research),
          updated.draft,
          updated.editedText,
          updated.insertable ? 1 : 0,
          updated.anchorConsumed ? 1 : 0,
          updated.error ?? null,
          updated.updatedAt,
          updated.completedAt ?? null,
          id,
        )
      this.sqlite.prepare("DELETE FROM writing_task_sources WHERE task_id=?").run(id)
      const insert = this.sqlite.prepare(`
        INSERT INTO writing_task_sources (task_id,skill_id,version_id,name,files_json)
        VALUES (?,?,?,?,?)
      `)
      for (const source of updated.research.sources) {
        insert.run(id, source.skillId, source.versionId, source.name, JSON.stringify(source.files))
      }
      this.sqlite
        .prepare(
          `
        UPDATE writing_task_attempts SET status=?,error=?,completed_at=?
        WHERE task_id=? AND attempt_number=(SELECT MAX(attempt_number) FROM writing_task_attempts WHERE task_id=?)
      `,
        )
        .run(updated.status, updated.error ?? null, updated.completedAt ?? null, id, id)
    })()
    return this.getWritingTask(id)!
  }

  appendWritingTaskEvent(
    taskId: string,
    input: { sequence: number; event: WritingTaskEvent },
  ): StoredWritingTaskEvent {
    if (!this.getWritingTask(taskId)) throw new Error("Writing task not found")
    const now = Date.now()
    this.sqlite
      .prepare(
        `
      INSERT INTO writing_task_events (task_id,sequence,event_json,created_at) VALUES (?,?,?,?)
    `,
      )
      .run(taskId, input.sequence, JSON.stringify(input.event), now)
    return { taskId, sequence: input.sequence, event: input.event, createdAt: now }
  }

  listWritingTaskEvents(taskId: string, afterSequence = 0): StoredWritingTaskEvent[] {
    return (
      this.sqlite
        .prepare(
          `
      SELECT * FROM writing_task_events WHERE task_id=? AND sequence>? ORDER BY sequence
    `,
        )
        .all(taskId, afterSequence) as any[]
    ).map(row => ({
      taskId: row.task_id,
      sequence: row.sequence,
      event: JSON.parse(row.event_json) as WritingTaskEvent,
      createdAt: row.created_at,
    }))
  }

  deleteWritingTask(id: string) {
    return this.sqlite.prepare("DELETE FROM writing_tasks WHERE id=?").run(id).changes > 0
  }

  clearWritingTasks() {
    return this.sqlite.prepare("DELETE FROM writing_tasks").run().changes
  }

  failInterruptedWritingTasks() {
    const now = Date.now()
    const message = "Writing task interrupted by service restart"
    return this.sqlite.transaction(() => {
      const result = this.sqlite
        .prepare(
          `
        UPDATE writing_tasks SET status='failed',insertable=0,error=?,updated_at=?,completed_at=?
        WHERE status IN ('preparing','researching','generating')
      `,
        )
        .run(message, now, now)
      this.sqlite
        .prepare(
          `
        UPDATE writing_task_attempts SET status='failed',error=?,completed_at=?
        WHERE status IN ('preparing','researching','generating')
      `,
        )
        .run(message, now)
      return result.changes
    })()
  }

  retryWritingTask(id: string) {
    const current = this.getWritingTask(id)
    if (!current) throw new Error("Writing task not found")
    if (["preparing", "researching", "generating"].includes(current.status)) {
      throw new Error("Active writing tasks cannot be retried")
    }
    const now = Date.now()
    this.sqlite.transaction(() => {
      this.sqlite
        .prepare(
          `
        UPDATE writing_tasks SET status='preparing',research_json=?,draft='',edited_text='',
          insertable=0,anchor_consumed=0,error=NULL,updated_at=?,completed_at=NULL WHERE id=?
      `,
        )
        .run(JSON.stringify({ calls: [], sources: [] }), now, id)
      const row = this.sqlite
        .prepare(
          `
        SELECT COALESCE(MAX(attempt_number),0)+1 next FROM writing_task_attempts WHERE task_id=?
      `,
        )
        .get(id) as { next: number }
      this.sqlite
        .prepare(
          `
        INSERT INTO writing_task_attempts (id,task_id,attempt_number,status,created_at)
        VALUES (?,?,?,?,?)
      `,
        )
        .run(randomUUID(), id, row.next, "preparing", now)
      this.sqlite.prepare("DELETE FROM writing_task_sources WHERE task_id=?").run(id)
    })()
    return this.getWritingTask(id)!
  }

  clearBusinessData() {
    this.sqlite.transaction(() => {
      const hasVectors = Boolean(
        this.sqlite
          .prepare("SELECT 1 FROM sqlite_master WHERE name='knowledge_card_vectors'")
          .get(),
      )
      if (hasVectors) {
        this.sqlite.exec(`
          DROP TABLE knowledge_card_vectors;
          DROP TABLE knowledge_skill_vectors;
        `)
      }
      for (const table of [
        "writing_task_events",
        "writing_task_sources",
        "writing_task_attempts",
        "writing_tasks",
        "knowledge_card_embedding_items",
        "knowledge_skill_embedding_items",
        "knowledge_embedding_metadata",
        "knowledge_vector_config",
        "knowledge_card_skill_sources",
        "knowledge_card_versions",
        "cards",
        "knowledge_skill_queue",
        "skill_versions",
        "skills",
        "domain_distill_runs",
        "domain_skill_versions",
        "domain_skills",
        "document_agent_messages",
        "document_read_events",
        "document_read_sessions",
        "document_snapshot_chunks",
        "document_snapshots",
        "jobs",
        "pages",
      ])
        this.sqlite.prepare(`DELETE FROM ${table}`).run()
    })()
  }
  getCardSettings(): CardSettings {
    const row = this.sqlite
      .prepare("SELECT card_similarity_threshold,card_similarity_top_k FROM settings WHERE id=1")
      .get() as any
    return {
      similarityThreshold: row.card_similarity_threshold,
      topK: row.card_similarity_top_k,
    }
  }

  private mapKnowledgeSkillQueue(row: any): KnowledgeSkillQueueItem {
    return {
      skillId: row.skill_id,
      targetVersionId: row.target_version_id,
      operation: row.operation,
      status: row.status,
      generation: row.generation,
      attempts: row.attempts,
      nextAttemptAt: row.next_attempt_at,
      lastError: row.last_error,
      leaseToken: row.lease_token,
      leaseGeneration: row.lease_generation,
      leaseExpiresAt: row.lease_expires_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }
  enqueueKnowledgeSkillChange(
    skillId: string,
    versionId: string | null,
    operation: "upsert" | "delete",
  ) {
    const now = Date.now()
    this.sqlite
      .prepare(
        `INSERT INTO knowledge_skill_queue
          (skill_id,target_version_id,operation,status,generation,attempts,created_at,updated_at)
         VALUES (?,?,?,'pending',1,0,?,?)
         ON CONFLICT(skill_id) DO UPDATE SET
          target_version_id=excluded.target_version_id,operation=excluded.operation,
          status=CASE WHEN knowledge_skill_queue.status='processing' THEN 'processing' ELSE 'pending' END,
          generation=knowledge_skill_queue.generation+1,next_attempt_at=NULL,last_error=NULL,
          lease_expires_at=CASE WHEN knowledge_skill_queue.status='processing' THEN knowledge_skill_queue.lease_expires_at ELSE NULL END,
          lease_token=CASE WHEN knowledge_skill_queue.status='processing' THEN knowledge_skill_queue.lease_token ELSE NULL END,
          lease_generation=CASE WHEN knowledge_skill_queue.status='processing' THEN knowledge_skill_queue.lease_generation ELSE NULL END,
          updated_at=excluded.updated_at`,
      )
      .run(skillId, versionId, operation, now, now)
    return this.listKnowledgeSkillQueue().find(item => item.skillId === skillId)!
  }
  listKnowledgeSkillQueue(): KnowledgeSkillQueueItem[] {
    return (
      this.sqlite
        .prepare("SELECT * FROM knowledge_skill_queue ORDER BY created_at,skill_id")
        .all() as any[]
    ).map(row => this.mapKnowledgeSkillQueue(row))
  }
  nextKnowledgeSkillAttemptAt() {
    if (!this.sqlite.open) return undefined
    const row = this.sqlite
      .prepare(
        "SELECT MIN(next_attempt_at) nextAttemptAt FROM knowledge_skill_queue WHERE status='retry_wait' AND next_attempt_at IS NOT NULL",
      )
      .get() as { nextAttemptAt: number | null }
    return row.nextAttemptAt ?? undefined
  }
  leaseKnowledgeSkillChange(now: number, leaseMs: number): KnowledgeSkillLease | undefined {
    return this.sqlite.transaction(() => {
      this.sqlite
        .prepare(
          "UPDATE knowledge_skill_queue SET status='pending',lease_expires_at=NULL,lease_token=NULL,lease_generation=NULL,updated_at=? WHERE status='processing' AND lease_expires_at<=?",
        )
        .run(now, now)
      const row = this.sqlite
        .prepare(
          `SELECT * FROM knowledge_skill_queue
           WHERE status='pending' OR (status='retry_wait' AND next_attempt_at<=?)
           ORDER BY updated_at,skill_id LIMIT 1`,
        )
        .get(now) as any
      if (!row) return undefined
      const leaseToken = randomUUID()
      const result = this.sqlite
        .prepare(
          `UPDATE knowledge_skill_queue SET status='processing',attempts=attempts+1,
            lease_expires_at=?,lease_token=?,lease_generation=generation,updated_at=?
           WHERE skill_id=? AND generation=? AND (status='pending' OR (status='retry_wait' AND next_attempt_at<=?))`,
        )
        .run(now + leaseMs, leaseToken, now, row.skill_id, row.generation, now)
      if (result.changes !== 1) return undefined
      return this.mapKnowledgeSkillQueue(
        this.sqlite
          .prepare("SELECT * FROM knowledge_skill_queue WHERE skill_id=?")
          .get(row.skill_id),
      ) as KnowledgeSkillLease
    })()
  }
  completeKnowledgeSkillChange(skillId: string, generation: number, leaseToken: string) {
    return this.sqlite.transaction(() => {
      const result = this.sqlite
        .prepare(
          `DELETE FROM knowledge_skill_queue
           WHERE skill_id=? AND generation=? AND lease_generation=? AND lease_token=? AND status='processing'`,
        )
        .run(skillId, generation, generation, leaseToken)
      if (result.changes === 1) return true
      this.sqlite
        .prepare(
          `UPDATE knowledge_skill_queue SET status='pending',next_attempt_at=NULL,
            lease_expires_at=NULL,lease_token=NULL,lease_generation=NULL,updated_at=?
           WHERE skill_id=? AND generation<>? AND lease_generation=? AND lease_token=? AND status='processing'`,
        )
        .run(Date.now(), skillId, generation, generation, leaseToken)
      return false
    })()
  }
  commitCardWorkerLease(lease: KnowledgeSkillLease, mutations: CardWorkerMutation[]) {
    return this.sqlite.transaction(() => {
      const owned = this.sqlite
        .prepare(
          "SELECT generation FROM knowledge_skill_queue WHERE skill_id=? AND status='processing' AND lease_generation=? AND lease_token=?",
        )
        .get(lease.skillId, lease.generation, lease.leaseToken) as
        { generation: number } | undefined
      if (!owned || owned.generation !== lease.generation) {
        this.completeKnowledgeSkillChange(lease.skillId, lease.generation, lease.leaseToken)
        return false
      }
      for (const mutation of mutations) {
        if (mutation.operation === "archive") {
          const unsupported = this.sqlite
            .prepare(
              `SELECT 1 FROM knowledge_card_skill_sources
               WHERE card_version_id=? AND skill_id<>? LIMIT 1`,
            )
            .get(mutation.expectedVersionId, mutation.triggerSkillId)
          if (unsupported)
            throw new Error("Card worker archive target still has non-trigger support")
          const result = this.sqlite
            .prepare(
              "UPDATE cards SET archived_at=? WHERE id=? AND current_version_id=? AND archived_at IS NULL",
            )
            .run(Date.now(), mutation.cardId, mutation.expectedVersionId)
          if (result.changes !== 1) throw new Error("Card worker archive target is missing")
          this.knowledgeRetriever.removeCard(mutation.cardId)
          continue
        }
        const cardId = mutation.operation === "create" ? randomUUID() : mutation.cardId
        const current = this.sqlite
          .prepare("SELECT current_version_id FROM cards WHERE id=?")
          .get(cardId) as { current_version_id: string } | undefined
        if (mutation.operation === "revise" && !current) throw new Error("Card not found")
        if (
          mutation.operation === "revise" &&
          current?.current_version_id !== mutation.expectedVersionId
        )
          throw new Error("Card worker revise target version changed")
        const versionId = randomUUID(),
          now = Date.now()
        if (mutation.operation === "create")
          this.sqlite
            .prepare(
              "INSERT INTO cards (id,job_id,title,summary,key_points,tags,source_context,created_at,current_version_id) VALUES (?,?,?,?,?,?,?,?,?)",
            )
            .run(
              cardId,
              null,
              mutation.card.title,
              mutation.card.summary,
              JSON.stringify(mutation.card.keyPoints),
              JSON.stringify(mutation.card.tags),
              mutation.card.sourceContext ?? null,
              now,
              versionId,
            )
        this.sqlite
          .prepare("INSERT INTO knowledge_card_versions VALUES (?,?,?,?,?,?,?,?,?,?)")
          .run(
            versionId,
            cardId,
            current?.current_version_id ?? null,
            mutation.card.title,
            mutation.card.summary,
            JSON.stringify(mutation.card.keyPoints),
            JSON.stringify(mutation.card.tags),
            mutation.card.sourceContext ?? null,
            mutation.changeReason,
            now,
          )
        if (mutation.operation === "revise") {
          const result = this.sqlite
            .prepare(
              "UPDATE cards SET current_version_id=?,archived_at=NULL WHERE id=? AND current_version_id=?",
            )
            .run(versionId, cardId, mutation.expectedVersionId)
          if (result.changes !== 1) throw new Error("Card worker revise target is missing")
        }
        const insertSource = this.sqlite.prepare(
          "INSERT INTO knowledge_card_skill_sources VALUES (?,?,?)",
        )
        for (const source of mutation.sources) {
          const persisted = this.getDomainSkillVersion(source.skillId, source.skillVersionId)
          if (!persisted)
            throw new Error("Card provenance must reference a persisted Skill version")
          insertSource.run(versionId, source.skillId, source.skillVersionId)
        }
        const text = [
          mutation.card.title,
          mutation.card.summary,
          ...mutation.card.keyPoints,
          ...mutation.card.tags,
        ].join("\n")
        const domain = this.getDomainSkillById(mutation.sources[0].skillId)?.domain
        if (!domain) throw new Error("Card provenance Skill not found")
        if (mutation.embedding)
          this.knowledgeRetriever.indexCard(
            { id: cardId, versionId, domain, text },
            mutation.embedding,
          )
      }
      if (!this.completeKnowledgeSkillChange(lease.skillId, lease.generation, lease.leaseToken))
        throw new Error("Card worker lease completion lost ownership")
      return true
    })()
  }

  commitDeletedSkillLease(lease: KnowledgeSkillLease) {
    return this.sqlite.transaction(() => {
      const owned = this.sqlite
        .prepare(
          "SELECT generation FROM knowledge_skill_queue WHERE skill_id=? AND status='processing' AND generation=? AND lease_generation=? AND lease_token=?",
        )
        .get(lease.skillId, lease.generation, lease.generation, lease.leaseToken)
      if (!owned) {
        this.completeKnowledgeSkillChange(lease.skillId, lease.generation, lease.leaseToken)
        return false
      }
      const cards = this.sqlite
        .prepare(
          `SELECT c.id cardId,c.current_version_id versionId FROM cards c JOIN knowledge_card_skill_sources s ON s.card_version_id=c.current_version_id WHERE s.skill_id=?`,
        )
        .all(lease.skillId) as Array<{ cardId: string; versionId: string }>
      for (const card of cards) {
        this.sqlite
          .prepare(
            "DELETE FROM knowledge_card_skill_sources WHERE card_version_id=? AND skill_id=?",
          )
          .run(card.versionId, lease.skillId)
        const support = this.sqlite
          .prepare("SELECT 1 FROM knowledge_card_skill_sources WHERE card_version_id=? LIMIT 1")
          .get(card.versionId)
        if (!support) {
          this.sqlite
            .prepare("UPDATE cards SET archived_at=? WHERE id=?")
            .run(Date.now(), card.cardId)
          this.knowledgeRetriever.removeCard(card.cardId)
        }
      }
      this.knowledgeRetriever.removeSkill(lease.skillId)
      if (!this.completeKnowledgeSkillChange(lease.skillId, lease.generation, lease.leaseToken))
        throw new Error("Card worker lease completion lost ownership")
      return true
    })()
  }
  retryKnowledgeSkillChange(
    skillId: string,
    generation: number,
    leaseToken: string,
    error: string,
    nextAttemptAt: number,
  ) {
    return this.sqlite.transaction(() => {
      const result = this.sqlite
        .prepare(
          `UPDATE knowledge_skill_queue SET status='retry_wait',last_error=?,next_attempt_at=?,
            lease_expires_at=NULL,lease_token=NULL,lease_generation=NULL,updated_at=?
           WHERE skill_id=? AND generation=? AND lease_generation=? AND lease_token=? AND status='processing'`,
        )
        .run(error, nextAttemptAt, Date.now(), skillId, generation, generation, leaseToken)
      if (result.changes === 0)
        this.sqlite
          .prepare(
            `UPDATE knowledge_skill_queue SET status='pending',next_attempt_at=NULL,
              lease_expires_at=NULL,lease_token=NULL,lease_generation=NULL,updated_at=?
             WHERE skill_id=? AND generation<>? AND lease_generation=? AND lease_token=? AND status='processing'`,
          )
          .run(Date.now(), skillId, generation, generation, leaseToken)
      return result.changes === 1
    })()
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
    const skill = this.listSkills().find(item => item.id === skillId)
    if (!skill) throw new Error("Skill not found")
    const active = skill.versions.find(version => version.id === skill.activeVersionId)
    if (active?.content === content) return { changed: false, versionId: active.id }
    const id = randomUUID()
    this.sqlite.transaction(() => {
      this.sqlite
        .prepare("INSERT INTO skill_versions VALUES (?,?,?,?,?)")
        .run(id, skillId, content, rationale, Date.now())
      this.sqlite.prepare("UPDATE skills SET active_version_id=? WHERE id=?").run(id, skillId)
    })()
    return { changed: true, versionId: id }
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
        id: s.id,
        name: s.name,
        content: s.versions.find(v => v.id === s.activeVersionId)?.content ?? "",
      }))
  }
  activeSkillsByIds(ids: string[]) {
    const activeById = new Map(this.activeSkills().map(skill => [skill.id, skill]))
    return [...new Set(ids)].flatMap(id => {
      const skill = activeById.get(id)
      return skill ? [skill] : []
    })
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
    const existing = this.getDomainSkill(input.domain, input.slug)
    const [result] = this.applyDomainSkillOperations(
      [
        existing
          ? {
              operation: "update" as const,
              skillId: existing.id,
              name: input.name,
              summary: input.summary,
              files: input.files,
              changeSummary: input.changeSummary,
            }
          : {
              operation: "create" as const,
              slug: input.slug,
              name: input.name,
              summary: input.summary,
              files: input.files,
              changeSummary: input.changeSummary,
            },
      ],
      { domain: input.domain, sourceUrl: input.sourceUrl },
    )
    return {
      skill: result.skill!,
      changed: result.changed,
      version: result.version,
    }
  }
  applyDomainSkillOperations(
    operations: DomainSkillMutationOperation[],
    source: { domain: string; sourceUrl: string },
  ): DomainSkillMutationResult[] {
    return this.sqlite.transaction((): DomainSkillMutationResult[] =>
      operations.map((operation): DomainSkillMutationResult => {
        if (operation.operation === "unchanged") return { operation: "unchanged", changed: false }

        const current =
          operation.operation === "create"
            ? this.getDomainSkill(source.domain, operation.slug)
            : this.getDomainSkillById(operation.skillId)
        if (operation.operation === "create" && current)
          throw new Error("Domain skill already exists")
        if (operation.operation !== "create" && (!current || current.domain !== source.domain))
          throw new Error("Domain skill mutation target is invalid")

        if (operation.operation === "delete") {
          this.sqlite.prepare("DELETE FROM domain_skill_versions WHERE skill_id=?").run(current!.id)
          this.sqlite.prepare("DELETE FROM domain_skills WHERE id=?").run(current!.id)
          this.enqueueKnowledgeSkillChange(current!.id, null, "delete")
          return {
            operation: "delete",
            changed: true,
            skill: current,
            previousFiles: current!.currentVersion.files,
          }
        }

        const canonical = JSON.stringify(
            Object.fromEntries(
              Object.entries(operation.files).sort(([a], [b]) => a.localeCompare(b)),
            ),
          ),
          hash = createHash("sha256").update(canonical).digest("hex")
        if (current?.currentVersion.contentHash === hash)
          return {
            operation: operation.operation,
            changed: false,
            skill: current,
            previousFiles: current.currentVersion.files,
          }

        const skillId = current?.id ?? randomUUID(),
          versionId = randomUUID(),
          now = Date.now(),
          slug = current?.slug ?? operation.slug,
          name = operation.name ?? current?.name,
          summary = operation.summary ?? current?.summary
        if (!slug || !name || !summary) throw new Error("Domain skill metadata is incomplete")
        if (!current)
          this.sqlite
            .prepare("INSERT INTO domain_skills VALUES (?,?,?,?,?,?,?,?)")
            .run(skillId, source.domain, slug, name, summary, versionId, now, now)
        this.sqlite
          .prepare("INSERT INTO domain_skill_versions VALUES (?,?,?,?,?,?,?,?)")
          .run(
            versionId,
            skillId,
            current?.currentVersionId ?? null,
            canonical,
            hash,
            source.sourceUrl,
            operation.changeSummary,
            now,
          )
        this.sqlite
          .prepare(
            "UPDATE domain_skills SET name=?,summary=?,current_version_id=?,updated_at=? WHERE id=?",
          )
          .run(name, summary, versionId, now, skillId)
        this.enqueueKnowledgeSkillChange(skillId, versionId, "upsert")
        const skill = this.getDomainSkillById(skillId)!
        return {
          operation: operation.operation,
          changed: true,
          skill,
          version: skill.currentVersion,
          previousFiles: current?.currentVersion.files,
        }
      }),
    )()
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

  createDocumentSnapshotUpload(input: {
    title: string
    url: string
    expectedSize: number
    chunkSize?: number
  }) {
    if (
      !Number.isInteger(input.expectedSize) ||
      input.expectedSize < 1 ||
      input.expectedSize > 20 * 1024 * 1024
    )
      throw new Error("Snapshot size is outside the allowed range")
    const id = randomUUID(),
      chunkSize = Math.max(16, Math.min(input.chunkSize ?? 256 * 1024, 1024 * 1024))
    this.sqlite
      .prepare(
        "INSERT INTO document_snapshots (id,title,url,status,expected_size,chunk_size,created_at) VALUES (?,?,?,?,?,?,?)",
      )
      .run(id, input.title, input.url, "uploading", input.expectedSize, chunkSize, Date.now())
    return { snapshotId: id, chunkSize }
  }

  putDocumentSnapshotChunk(snapshotId: string, index: number, data: Uint8Array) {
    if (!Number.isInteger(index) || index < 0) throw new Error("Invalid snapshot chunk index")
    const snapshot = this.sqlite
      .prepare("SELECT * FROM document_snapshots WHERE id=?")
      .get(snapshotId) as any
    if (!snapshot) throw new Error("Document snapshot not found")
    if (snapshot.status !== "uploading") throw new Error("Document snapshot is not uploading")
    const bytes = Buffer.from(data)
    if (!bytes.length || bytes.length > snapshot.chunk_size)
      throw new Error("Snapshot chunk size is invalid")
    const existing = this.sqlite
      .prepare("SELECT data FROM document_snapshot_chunks WHERE snapshot_id=? AND chunk_index=?")
      .get(snapshotId, index) as { data: Buffer } | undefined
    if (existing) {
      if (!existing.data.equals(bytes))
        throw new Error("Snapshot chunk conflicts with existing data")
      return { ok: true, duplicate: true }
    }
    this.sqlite
      .prepare("INSERT INTO document_snapshot_chunks VALUES (?,?,?)")
      .run(snapshotId, index, bytes)
    return { ok: true, duplicate: false }
  }

  finalizeDocumentSnapshot(snapshotId: string, expectedChunks: number, expectedHash: string) {
    const snapshot = this.sqlite
      .prepare("SELECT * FROM document_snapshots WHERE id=?")
      .get(snapshotId) as any
    if (!snapshot) throw new Error("Document snapshot not found")
    if (snapshot.status === "ready") return this.getDocumentSnapshot(snapshotId)!
    if (snapshot.status !== "uploading") throw new Error("Document snapshot is not uploading")
    const chunks = this.sqlite
      .prepare(
        "SELECT chunk_index,data FROM document_snapshot_chunks WHERE snapshot_id=? ORDER BY chunk_index",
      )
      .all(snapshotId) as Array<{ chunk_index: number; data: Buffer }>
    if (!Number.isInteger(expectedChunks) || expectedChunks < 1 || chunks.length !== expectedChunks)
      throw new Error("Snapshot chunk count does not match")
    if (chunks.some((chunk, index) => chunk.chunk_index !== index))
      throw new Error("Snapshot chunks are incomplete")
    const bytes = Buffer.concat(chunks.map(chunk => chunk.data))
    if (bytes.length !== snapshot.expected_size) throw new Error("Snapshot size does not match")
    const hash = createHash("sha256").update(bytes).digest("hex")
    if (hash !== expectedHash) throw new Error("Snapshot hash does not match")
    const document = JSON.parse(bytes.toString("utf8"))
    this.sqlite.transaction(() => {
      this.sqlite
        .prepare(
          "UPDATE document_snapshots SET status='ready',content_hash=?,compressed_data=?,completed_at=? WHERE id=?",
        )
        .run(hash, brotliCompressSync(bytes), Date.now(), snapshotId)
      this.sqlite
        .prepare("DELETE FROM document_snapshot_chunks WHERE snapshot_id=?")
        .run(snapshotId)
    })()
    return { id: snapshotId, title: snapshot.title, url: snapshot.url, hash, document }
  }

  getDocumentSnapshot(snapshotId: string) {
    const row = this.sqlite
      .prepare("SELECT * FROM document_snapshots WHERE id=?")
      .get(snapshotId) as any
    if (!row || row.status !== "ready" || !row.compressed_data) return undefined
    return {
      id: row.id as string,
      title: row.title as string,
      url: row.url as string,
      hash: row.content_hash as string,
      document: JSON.parse(brotliDecompressSync(row.compressed_data).toString("utf8")),
      createdAt: row.created_at as number,
      completedAt: row.completed_at as number,
    }
  }

  getDocumentSnapshotMetadata(snapshotId: string) {
    const row = this.sqlite
      .prepare(
        "SELECT id,title,url,content_hash,created_at,completed_at FROM document_snapshots WHERE id=? AND status='ready'",
      )
      .get(snapshotId) as any
    if (!row) return undefined
    return {
      id: row.id as string,
      title: row.title as string,
      url: row.url as string,
      hash: row.content_hash as string,
      createdAt: row.created_at as number,
      completedAt: row.completed_at as number,
    }
  }

  private mapDocumentReadSession(row: any): DocumentReadSession {
    return {
      id: row.id,
      snapshotId: row.snapshot_id,
      status: row.status,
      phase: row.phase,
      toolCalls: row.tool_calls,
      characters: row.characters,
      error: row.error ?? undefined,
      finalContext: row.final_context_json ? JSON.parse(row.final_context_json) : undefined,
      result: row.result_json ? JSON.parse(row.result_json) : undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      completedAt: row.completed_at ?? undefined,
    }
  }

  createDocumentReadSession(snapshotId: string) {
    if (!this.getDocumentSnapshot(snapshotId)) throw new Error("Document snapshot is not ready")
    const id = randomUUID(),
      now = Date.now()
    this.sqlite
      .prepare(
        "INSERT INTO document_read_sessions (id,snapshot_id,status,phase,created_at,updated_at) VALUES (?,?,?,?,?,?)",
      )
      .run(id, snapshotId, "queued", "Queued", now, now)
    return this.getDocumentReadSession(id)!
  }

  updateDocumentReadSession(
    id: string,
    patch: Partial<
      Pick<
        DocumentReadSession,
        "status" | "phase" | "toolCalls" | "characters" | "error" | "finalContext" | "result"
      >
    >,
  ) {
    const current = this.getDocumentReadSession(id)
    if (!current) throw new Error("Document read session not found")
    const status = patch.status ?? current.status,
      terminal = status === "succeeded" || status === "failed"
    this.sqlite
      .prepare(
        "UPDATE document_read_sessions SET status=?,phase=?,tool_calls=?,characters=?,error=?,final_context_json=?,result_json=?,updated_at=?,completed_at=? WHERE id=?",
      )
      .run(
        status,
        patch.phase ?? current.phase,
        patch.toolCalls ?? current.toolCalls,
        patch.characters ?? current.characters,
        patch.error ?? current.error ?? null,
        JSON.stringify(patch.finalContext ?? current.finalContext ?? null),
        JSON.stringify(patch.result ?? current.result ?? null),
        Date.now(),
        terminal ? Date.now() : (current.completedAt ?? null),
        id,
      )
    return this.getDocumentReadSession(id)!
  }

  getDocumentReadSession(id: string) {
    const row = this.sqlite
      .prepare("SELECT * FROM document_read_sessions WHERE id=?")
      .get(id) as any
    return row ? this.mapDocumentReadSession(row) : undefined
  }

  listDocumentReadSessions() {
    return (
      this.sqlite
        .prepare("SELECT * FROM document_read_sessions ORDER BY created_at DESC")
        .all() as any[]
    ).map(row => this.mapDocumentReadSession(row))
  }

  addDocumentReadEvent(
    sessionId: string,
    event: {
      type: string
      input: unknown
      outputSummary: string
      nodeIds?: string[]
      characters?: number
    },
  ) {
    if (!this.getDocumentReadSession(sessionId)) throw new Error("Document read session not found")
    const result = this.sqlite
      .prepare(
        "INSERT INTO document_read_events (session_id,type,input_json,output_summary,node_ids_json,characters,created_at) VALUES (?,?,?,?,?,?,?)",
      )
      .run(
        sessionId,
        event.type,
        JSON.stringify(event.input),
        event.outputSummary,
        JSON.stringify(event.nodeIds ?? []),
        event.characters ?? 0,
        Date.now(),
      )
    return Number(result.lastInsertRowid)
  }

  listDocumentReadEvents(sessionId: string) {
    return (
      this.sqlite
        .prepare("SELECT * FROM document_read_events WHERE session_id=? ORDER BY id")
        .all(sessionId) as any[]
    ).map(row => ({
      id: row.id as number,
      sessionId: row.session_id as string,
      type: row.type as string,
      input: JSON.parse(row.input_json),
      outputSummary: row.output_summary as string,
      nodeIds: JSON.parse(row.node_ids_json) as string[],
      characters: row.characters as number,
      createdAt: row.created_at as number,
    }))
  }

  addDocumentAgentMessage(
    sessionId: string,
    message: Omit<AgentMessage, "id" | "sessionId" | "createdAt">,
  ) {
    if (!this.getDocumentReadSession(sessionId)) throw new Error("Document read session not found")
    const result = this.sqlite
      .prepare(
        "INSERT INTO document_agent_messages (session_id,step_index,role,kind,content_json,tool_name,tool_call_id,created_at) VALUES (?,?,?,?,?,?,?,?)",
      )
      .run(
        sessionId,
        message.stepIndex,
        message.role,
        message.kind,
        serializeAgentContent(message.content),
        message.toolName ?? null,
        message.toolCallId ?? null,
        Date.now(),
      )
    return Number(result.lastInsertRowid)
  }

  listDocumentAgentMessages(sessionId: string): AgentMessage[] {
    return (
      this.sqlite
        .prepare("SELECT * FROM document_agent_messages WHERE session_id=? ORDER BY id")
        .all(sessionId) as any[]
    ).map(row => ({
      id: row.id,
      sessionId: row.session_id,
      stepIndex: row.step_index,
      role: row.role,
      kind: row.kind,
      content: JSON.parse(row.content_json),
      toolName: row.tool_name ?? undefined,
      toolCallId: row.tool_call_id ?? undefined,
      createdAt: row.created_at,
    }))
  }
}

export function createDatabase(path: string) {
  return new DistillDatabase(new Database(path))
}
