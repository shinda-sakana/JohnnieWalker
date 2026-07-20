import type Database from "better-sqlite3"
import { createHash } from "node:crypto"
import * as sqliteVec from "sqlite-vec"

export type SkillVersionForIndex = {
  id: string
  skillId: string
  files: Record<string, string>
  contentHash: string
}

export type KnowledgeChunk = {
  id: string
  skillId: string
  versionId: string
  path: string
  index: number
  contentHash: string
  text: string
}

export type CardCandidate = {
  cardId: string
  versionId: string
  domain: string
  text: string
  distance: number
}
export type KnowledgeCandidate = {
  chunkId: string
  skillId: string
  versionId: string
  path: string
  text: string
  distance: number
}

export type CardSearchResult = CardCandidate[] & {
  status: "ready" | "stale"
  reason?: "model" | "dimensions" | "uninitialized"
}

export type EmbeddingVector = { model: string; vector: number[] }
export type EmbeddingBatch = { model: string; vectors: number[][] }

export const MAX_EMBEDDING_DIMENSIONS = 32_768
export const DEFAULT_SIMILARITY_THRESHOLD = 0.82
export const DEFAULT_SIMILARITY_TOP_K = 5
const loadedConnections = new WeakSet<Database.Database>()

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex")

export function chunkKnowledgeSkill(version: SkillVersionForIndex): KnowledgeChunk[] {
  const chunks: KnowledgeChunk[] = []
  for (const path of Object.keys(version.files).sort()) {
    const parts = version.files[path]
      .replace(/\r\n?/g, "\n")
      .split(/\n\s*\n+/)
      .map(value => value.trim())
      .filter(Boolean)
    parts.forEach((text, index) => {
      const contentHash = sha256(text)
      chunks.push({
        id: sha256([version.skillId, version.id, path, String(index), contentHash].join("\u0000")),
        skillId: version.skillId,
        versionId: version.id,
        path,
        index,
        contentHash,
        text,
      })
    })
  }
  return chunks
}

export function cosineDistanceLimit(threshold: number) {
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold > 1)
    throw new Error("Cosine similarity threshold must be greater than 0 and at most 1")
  return 1 - threshold
}

function validateVector(vector: number[]) {
  if (!vector.length || vector.length > MAX_EMBEDDING_DIMENSIONS)
    throw new Error(`Embedding vector dimensions must be between 1 and ${MAX_EMBEDDING_DIMENSIONS}`)
  if (vector.some(value => !Number.isFinite(value)))
    throw new Error("Embedding vector must contain only finite values")
}

function float32(vector: number[]) {
  validateVector(vector)
  const values = Float32Array.from(vector)
  return Buffer.from(values.buffer, values.byteOffset, values.byteLength)
}

function searchResult(
  candidates: CardCandidate[],
  status: CardSearchResult["status"],
  reason?: CardSearchResult["reason"],
) {
  return Object.assign(candidates, { status, ...(reason ? { reason } : {}) }) as CardSearchResult
}

export class KnowledgeRetriever {
  constructor(
    private readonly sqlite: Database.Database,
    loadExtension: (database: Database.Database) => void = sqliteVec.load,
  ) {
    if (!loadedConnections.has(sqlite)) {
      loadExtension(sqlite)
      loadedConnections.add(sqlite)
    }
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS knowledge_vector_config (
        id INTEGER PRIMARY KEY CHECK(id=1),
        embedding_model TEXT NOT NULL,
        dimensions INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS knowledge_card_embedding_items (
        rowid INTEGER PRIMARY KEY,
        card_id TEXT NOT NULL UNIQUE,
        version_id TEXT NOT NULL,
        domain TEXT NOT NULL,
        text TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS knowledge_skill_embedding_items (
        rowid INTEGER PRIMARY KEY,
        chunk_id TEXT NOT NULL UNIQUE,
        skill_id TEXT NOT NULL,
        version_id TEXT NOT NULL,
        source_path TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        text TEXT NOT NULL
      );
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
    if (this.config()) this.cleanupStalePhysicalRows()
  }

  private config() {
    return this.sqlite
      .prepare("SELECT embedding_model model,dimensions FROM knowledge_vector_config WHERE id=1")
      .get() as { model: string; dimensions: number } | undefined
  }

  private createPhysicalIndex(dimensions: number) {
    this.sqlite.exec(`
      CREATE VIRTUAL TABLE knowledge_card_vectors USING vec0(embedding float[${dimensions}] distance_metric=cosine);
      CREATE VIRTUAL TABLE knowledge_skill_vectors USING vec0(embedding float[${dimensions}] distance_metric=cosine);
    `)
  }

  private invalidatePhysicalRows() {
    this.sqlite.prepare("UPDATE knowledge_embedding_metadata SET stale=1").run()
    this.sqlite.prepare("DELETE FROM knowledge_card_embedding_items").run()
    this.sqlite.prepare("DELETE FROM knowledge_skill_embedding_items").run()
    this.sqlite.prepare("DELETE FROM knowledge_card_vectors").run()
    this.sqlite.prepare("DELETE FROM knowledge_skill_vectors").run()
  }

  private cleanupStalePhysicalRows() {
    const config = this.config()!
    this.sqlite.transaction(() => {
      this.sqlite
        .prepare(
          `UPDATE knowledge_embedding_metadata SET stale=1
           WHERE embedding_model<>? OR dimensions<>?`,
        )
        .run(config.model, config.dimensions)
      this.sqlite
        .prepare(
          `DELETE FROM knowledge_card_vectors WHERE rowid IN (
             SELECT i.rowid FROM knowledge_card_embedding_items i
             LEFT JOIN knowledge_embedding_metadata m
               ON m.source_type='card' AND m.source_id=i.card_id AND m.source_version_id=i.version_id
             WHERE m.source_id IS NULL OR m.stale=1
           )`,
        )
        .run()
      this.sqlite
        .prepare(
          `DELETE FROM knowledge_card_embedding_items WHERE rowid IN (
             SELECT i.rowid FROM knowledge_card_embedding_items i
             LEFT JOIN knowledge_embedding_metadata m
               ON m.source_type='card' AND m.source_id=i.card_id AND m.source_version_id=i.version_id
             WHERE m.source_id IS NULL OR m.stale=1
           )`,
        )
        .run()
      this.sqlite
        .prepare(
          `DELETE FROM knowledge_skill_vectors WHERE rowid IN (
             SELECT i.rowid FROM knowledge_skill_embedding_items i
             LEFT JOIN knowledge_embedding_metadata m
               ON m.source_type='skill' AND m.source_id=i.skill_id
              AND m.source_version_id=i.version_id AND m.source_path=i.source_path
              AND m.chunk_index=i.chunk_index
             WHERE m.source_id IS NULL OR m.stale=1
           )`,
        )
        .run()
      this.sqlite
        .prepare(
          `DELETE FROM knowledge_skill_embedding_items WHERE rowid IN (
             SELECT i.rowid FROM knowledge_skill_embedding_items i
             LEFT JOIN knowledge_embedding_metadata m
               ON m.source_type='skill' AND m.source_id=i.skill_id
              AND m.source_version_id=i.version_id AND m.source_path=i.source_path
              AND m.chunk_index=i.chunk_index
             WHERE m.source_id IS NULL OR m.stale=1
           )`,
        )
        .run()
    })()
  }

  private ensureIndex(model: string, dimensions: number) {
    const current = this.config()
    if (current) {
      if (current.model === model && current.dimensions === dimensions) return
      if (current.dimensions === dimensions) {
        this.invalidatePhysicalRows()
      } else {
        this.sqlite.prepare("UPDATE knowledge_embedding_metadata SET stale=1").run()
        this.sqlite.prepare("DELETE FROM knowledge_card_embedding_items").run()
        this.sqlite.prepare("DELETE FROM knowledge_skill_embedding_items").run()
        this.sqlite.exec(`
            DROP TABLE knowledge_card_vectors;
            DROP TABLE knowledge_skill_vectors;
          `)
        this.createPhysicalIndex(dimensions)
      }
      this.sqlite
        .prepare("UPDATE knowledge_vector_config SET embedding_model=?,dimensions=? WHERE id=1")
        .run(model, dimensions)
      return
    }
    this.createPhysicalIndex(dimensions)
    this.sqlite
      .prepare("INSERT INTO knowledge_vector_config (id,embedding_model,dimensions) VALUES (1,?,?)")
      .run(model, dimensions)
  }

  indexCard(
    card: { id: string; versionId: string; domain: string; text: string },
    embedding: EmbeddingVector,
  ) {
    validateVector(embedding.vector)
    this.sqlite.transaction(() => {
      this.ensureIndex(embedding.model, embedding.vector.length)
      const previous = this.sqlite
        .prepare("SELECT rowid FROM knowledge_card_embedding_items WHERE card_id=?")
        .get(card.id) as { rowid: number } | undefined
      if (previous) {
        this.sqlite.prepare("DELETE FROM knowledge_card_vectors WHERE rowid=?").run(previous.rowid)
        this.sqlite
          .prepare("DELETE FROM knowledge_card_embedding_items WHERE rowid=?")
          .run(previous.rowid)
        this.sqlite
          .prepare(
            "DELETE FROM knowledge_embedding_metadata WHERE source_type='card' AND source_id=?",
          )
          .run(card.id)
      }
      const result = this.sqlite
        .prepare("INSERT INTO knowledge_card_vectors (embedding) VALUES (?)")
        .run(float32(embedding.vector))
      this.sqlite
        .prepare(
          "INSERT INTO knowledge_card_embedding_items (rowid,card_id,version_id,domain,text) VALUES (?,?,?,?,?)",
        )
        .run(Number(result.lastInsertRowid), card.id, card.versionId, card.domain, card.text)
      this.sqlite
        .prepare(
          `INSERT INTO knowledge_embedding_metadata
            (source_type,source_id,source_version_id,source_path,chunk_index,content_hash,embedding_model,dimensions,stale,updated_at)
           VALUES ('card',?,?, '',0,?,?,?,?,?)
           ON CONFLICT(source_type,source_id,source_version_id,source_path,chunk_index)
           DO UPDATE SET content_hash=excluded.content_hash,embedding_model=excluded.embedding_model,
             dimensions=excluded.dimensions,stale=0,updated_at=excluded.updated_at`,
        )
        .run(
          card.id,
          card.versionId,
          sha256(card.text),
          embedding.model,
          embedding.vector.length,
          0,
          Date.now(),
        )
    })()
    return { status: "ready" } as const
  }

  removeCard(cardId: string) {
    const previous = this.sqlite
      .prepare("SELECT rowid FROM knowledge_card_embedding_items WHERE card_id=?")
      .get(cardId) as { rowid: number } | undefined
    if (!previous) return false
    this.sqlite.transaction(() => {
      this.sqlite.prepare("DELETE FROM knowledge_card_vectors WHERE rowid=?").run(previous.rowid)
      this.sqlite
        .prepare("DELETE FROM knowledge_card_embedding_items WHERE rowid=?")
        .run(previous.rowid)
      this.sqlite
        .prepare(
          "DELETE FROM knowledge_embedding_metadata WHERE source_type='card' AND source_id=?",
        )
        .run(cardId)
    })()
    return true
  }

  indexSkill(version: SkillVersionForIndex, embedding: EmbeddingBatch) {
    const chunks = chunkKnowledgeSkill(version)
    if (chunks.length !== embedding.vectors.length)
      throw new Error("Skill chunk and embedding counts do not match")
    const dimensions = embedding.vectors[0]?.length
    if (!dimensions || embedding.vectors.some(vector => vector.length !== dimensions))
      throw new Error("Skill embeddings must use one non-zero dimension")
    embedding.vectors.forEach(validateVector)
    this.sqlite.transaction(() => {
      this.ensureIndex(embedding.model, dimensions)
      this.removeSkill(version.skillId)
      const insertItem = this.sqlite.prepare(
        "INSERT INTO knowledge_skill_embedding_items (rowid,chunk_id,skill_id,version_id,source_path,chunk_index,content_hash,text) VALUES (?,?,?,?,?,?,?,?)",
      )
      const insertVector = this.sqlite.prepare(
        "INSERT INTO knowledge_skill_vectors (embedding) VALUES (?)",
      )
      const insertMetadata = this.sqlite.prepare(
        `INSERT OR REPLACE INTO knowledge_embedding_metadata
          (source_type,source_id,source_version_id,source_path,chunk_index,content_hash,embedding_model,dimensions,stale,updated_at)
         VALUES ('skill',?,?,?,?,?,?,?,?,?)`,
      )
      chunks.forEach((chunk, index) => {
        const vectorResult = insertVector.run(float32(embedding.vectors[index]))
        insertItem.run(
          Number(vectorResult.lastInsertRowid),
          chunk.id,
          chunk.skillId,
          chunk.versionId,
          chunk.path,
          chunk.index,
          chunk.contentHash,
          chunk.text,
        )
        insertMetadata.run(
          chunk.skillId,
          chunk.versionId,
          chunk.path,
          chunk.index,
          chunk.contentHash,
          embedding.model,
          dimensions,
          0,
          Date.now(),
        )
      })
    })()
    return { status: "ready" as const, chunks: chunks.length }
  }

  removeSkill(skillId: string) {
    const rows = this.sqlite
      .prepare("SELECT rowid FROM knowledge_skill_embedding_items WHERE skill_id=?")
      .all(skillId) as Array<{ rowid: number }>
    if (!rows.length) return 0
    this.sqlite.transaction(() => {
      const removeVector = this.sqlite.prepare("DELETE FROM knowledge_skill_vectors WHERE rowid=?")
      rows.forEach(row => removeVector.run(row.rowid))
      this.sqlite
        .prepare("DELETE FROM knowledge_skill_embedding_items WHERE skill_id=?")
        .run(skillId)
      this.sqlite
        .prepare(
          "DELETE FROM knowledge_embedding_metadata WHERE source_type='skill' AND source_id=?",
        )
        .run(skillId)
    })()
    return rows.length
  }

  hasCompleteSkillIndex(version: SkillVersionForIndex, model: string) {
    const config = this.config()
    if (!config || config.model !== model) return false
    const expected = chunkKnowledgeSkill(version)
    if (!expected.length) return false
    const rows = this.sqlite
      .prepare(
        `SELECT i.chunk_id chunkId,i.source_path path,i.chunk_index chunkIndex,
                i.content_hash contentHash,m.content_hash metadataContentHash,
                m.embedding_model model,m.dimensions,m.stale
         FROM knowledge_skill_embedding_items i
         JOIN knowledge_embedding_metadata m
           ON m.source_type='skill' AND m.source_id=i.skill_id
          AND m.source_version_id=i.version_id AND m.source_path=i.source_path
          AND m.chunk_index=i.chunk_index
         WHERE i.skill_id=? AND i.version_id=?`,
      )
      .all(version.skillId, version.id) as Array<{
      chunkId: string
      path: string
      chunkIndex: number
      contentHash: string
      metadataContentHash: string
      model: string
      dimensions: number
      stale: number
    }>
    if (rows.length !== expected.length) return false
    const actual = new Map(rows.map(row => [`${row.path}\0${row.chunkIndex}`, row]))
    return expected.every(chunk => {
      const row = actual.get(`${chunk.path}\0${chunk.index}`)
      return (
        row?.chunkId === chunk.id &&
        row.contentHash === chunk.contentHash &&
        row.metadataContentHash === chunk.contentHash &&
        row.model === model &&
        row.dimensions === config.dimensions &&
        row.stale === 0
      )
    })
  }

  findSimilarCards(
    vector: number[],
    options: { model?: string; threshold?: number; topK?: number } = {},
  ): CardSearchResult {
    validateVector(vector)
    const threshold = options.threshold ?? DEFAULT_SIMILARITY_THRESHOLD
    const topK = options.topK ?? DEFAULT_SIMILARITY_TOP_K
    cosineDistanceLimit(threshold)
    if (!Number.isInteger(topK) || topK < 1 || topK > 50)
      throw new Error("Top-K must be an integer between 1 and 50")
    const config = this.config()
    if (!config) return searchResult([], "stale", "uninitialized")
    const model = options.model ?? config.model
    if (config.model !== model) return searchResult([], "stale", "model")
    if (config.dimensions !== vector.length) return searchResult([], "stale", "dimensions")
    this.cleanupStalePhysicalRows()
    const hasCards = Boolean(
      this.sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cards'").get(),
    )
    const activeCardClause = hasCards
      ? "AND EXISTS (SELECT 1 FROM cards c WHERE c.id=i.card_id AND c.archived_at IS NULL)"
      : ""
    const rows = this.sqlite
      .prepare(
        `SELECT i.card_id cardId,i.version_id versionId,i.domain,i.text,v.distance
         FROM knowledge_card_vectors v
         JOIN knowledge_card_embedding_items i ON i.rowid=v.rowid
         JOIN knowledge_embedding_metadata m
           ON m.source_type='card' AND m.source_id=i.card_id AND m.source_version_id=i.version_id
         WHERE v.embedding MATCH ? AND v.distance <= ? AND k = ?
           AND m.stale=0 AND m.embedding_model=? AND m.dimensions=? ${activeCardClause}
         ORDER BY v.distance ASC LIMIT ?`,
      )
      .all(
        float32(vector),
        cosineDistanceLimit(threshold),
        topK,
        model,
        vector.length,
        topK,
      ) as CardCandidate[]
    return searchResult(rows, "ready")
  }

  findSimilarKnowledge(
    vector: number[],
    options: { model?: string; threshold?: number; topK?: number; excludeSkillId?: string } = {},
  ): KnowledgeCandidate[] {
    validateVector(vector)
    const threshold = options.threshold ?? DEFAULT_SIMILARITY_THRESHOLD
    const topK = options.topK ?? DEFAULT_SIMILARITY_TOP_K
    cosineDistanceLimit(threshold)
    if (!Number.isInteger(topK) || topK < 1 || topK > 50)
      throw new Error("Top-K must be an integer between 1 and 50")
    const config = this.config()
    if (
      !config ||
      (options.model && config.model !== options.model) ||
      config.dimensions !== vector.length
    )
      return []
    this.cleanupStalePhysicalRows()
    const excludedChunks = options.excludeSkillId
      ? (
          this.sqlite
            .prepare("SELECT COUNT(*) count FROM knowledge_skill_embedding_items WHERE skill_id=?")
            .get(options.excludeSkillId) as { count: number }
        ).count
      : 0
    const candidateK = topK + excludedChunks
    return this.sqlite
      .prepare(
        `SELECT i.chunk_id chunkId,i.skill_id skillId,i.version_id versionId,i.source_path path,i.text,v.distance
       FROM knowledge_skill_vectors v
       JOIN knowledge_skill_embedding_items i ON i.rowid=v.rowid
       JOIN knowledge_embedding_metadata m ON m.source_type='skill' AND m.source_id=i.skill_id
         AND m.source_version_id=i.version_id AND m.source_path=i.source_path AND m.chunk_index=i.chunk_index
       WHERE v.embedding MATCH ? AND v.distance <= ? AND k = ? AND m.stale=0
         AND m.embedding_model=? AND m.dimensions=? AND (? IS NULL OR i.skill_id<>?)
       ORDER BY v.distance ASC LIMIT ?`,
      )
      .all(
        float32(vector),
        cosineDistanceLimit(threshold),
        candidateK,
        options.model ?? config.model,
        vector.length,
        options.excludeSkillId ?? null,
        options.excludeSkillId ?? null,
        topK,
      ) as KnowledgeCandidate[]
  }
}
