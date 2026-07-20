import Database from "better-sqlite3"
import { afterEach, describe, expect, it } from "vitest"
import * as sqliteVec from "sqlite-vec"
import {
  MAX_EMBEDDING_DIMENSIONS,
  KnowledgeRetriever,
  chunkKnowledgeSkill,
  cosineDistanceLimit,
} from "./knowledge-retrieval"

describe("local knowledge retrieval", () => {
  const databases: Database.Database[] = []

  afterEach(() => {
    databases.splice(0).forEach(database => database.close())
  })

  function createRetriever() {
    const database = new Database(":memory:")
    databases.push(database)
    return new KnowledgeRetriever(database)
  }

  it("creates deterministic chunks and IDs from stable source metadata", () => {
    const version = {
      id: "version-1",
      skillId: "skill-1",
      files: {
        "references/z.md": "Zulu\n\nSecond section",
        "SKILL.md": "Alpha\n\nBeta",
      },
      contentHash: "version-hash",
    }

    const first = chunkKnowledgeSkill(version)
    const second = chunkKnowledgeSkill({ ...version, files: { ...version.files } })

    expect(second).toEqual(first)
    expect(first.map(chunk => [chunk.path, chunk.index, chunk.text])).toEqual([
      ["SKILL.md", 0, "Alpha"],
      ["SKILL.md", 1, "Beta"],
      ["references/z.md", 0, "Zulu"],
      ["references/z.md", 1, "Second section"],
    ])
    expect(first[0].id).toMatch(/^[a-f0-9]{64}$/)
    expect(chunkKnowledgeSkill({ ...version, id: "version-2" })[0].id).not.toBe(first[0].id)
  })

  it("converts cosine similarity thresholds to distance limits", () => {
    expect(cosineDistanceLimit(0.82)).toBeCloseTo(0.18)
  })

  it("retrieves exact Top-K card candidates globally across domains", () => {
    const retriever = createRetriever()
    retriever.indexCard(
      { id: "closest", versionId: "card-v1", domain: "first.example", text: "Closest" },
      { model: "embedding-a", vector: [1, 0] },
    )
    retriever.indexCard(
      { id: "second", versionId: "card-v2", domain: "second.example", text: "Second" },
      { model: "embedding-a", vector: [0.98, 0.2] },
    )
    retriever.indexCard(
      { id: "third", versionId: "card-v3", domain: "first.example", text: "Third" },
      { model: "embedding-a", vector: [0.9, 0.4] },
    )

    const results = retriever.findSimilarCards([1, 0], {
      model: "embedding-a",
      threshold: 0.8,
      topK: 2,
    })

    expect(results.status).toBe("ready")
    expect(results.map(result => result.cardId)).toEqual(["closest", "second"])
    expect(results.map(result => result.domain)).toEqual(["first.example", "second.example"])
  })

  it("keeps incompatible queries read-only and preserves the active generation", () => {
    const database = new Database(":memory:")
    databases.push(database)
    const retriever = new KnowledgeRetriever(database)
    retriever.indexCard(
      { id: "card", versionId: "card-v1", domain: "example.com", text: "Card" },
      { model: "embedding-a", vector: [1, 0] },
    )

    const wrongModel = retriever.findSimilarCards([1, 0], {
      model: "embedding-b",
      threshold: 0.01,
      topK: 5,
    })
    const wrongDimension = retriever.findSimilarCards([1, 0, 0], {
      model: "embedding-a",
      threshold: 0.01,
      topK: 5,
    })

    expect(wrongModel.status).toBe("stale")
    expect(wrongModel).toHaveLength(0)
    expect(wrongDimension.status).toBe("stale")
    expect(wrongDimension).toHaveLength(0)
    expect(
      database.prepare("SELECT count(*) count FROM knowledge_card_embedding_items").get(),
    ).toEqual({ count: 1 })
    expect(
      database
        .prepare(
          "SELECT embedding_model model,dimensions,stale FROM knowledge_embedding_metadata WHERE source_type='card' AND source_id='card'",
        )
        .get(),
    ).toEqual({ model: "embedding-a", dimensions: 2, stale: 0 })

    expect(
      retriever.findSimilarCards([1, 0], {
        model: "embedding-a",
        threshold: 0.5,
        topK: 5,
      }),
    ).toHaveLength(1)
  })

  it("rolls back generation reset when the triggering entity write fails", () => {
    const database = new Database(":memory:")
    databases.push(database)
    const retriever = new KnowledgeRetriever(database)
    retriever.indexCard(
      { id: "stable", versionId: "stable-v1", domain: "example.com", text: "Stable" },
      { model: "embedding-a", vector: [1, 0] },
    )
    database.exec(`
      CREATE TEMP TRIGGER fail_card_mapping BEFORE INSERT ON knowledge_card_embedding_items
      WHEN NEW.card_id='fail' BEGIN SELECT RAISE(ABORT, 'injected entity write failure'); END;
    `)

    expect(() =>
      retriever.indexCard(
        { id: "fail", versionId: "fail-v1", domain: "example.com", text: "Fail" },
        { model: "embedding-b", vector: [1, 0, 0] },
      ),
    ).toThrow(/injected entity write failure/)
    expect(
      database
        .prepare("SELECT embedding_model model,dimensions FROM knowledge_vector_config WHERE id=1")
        .get(),
    ).toEqual({ model: "embedding-a", dimensions: 2 })
    expect(retriever.findSimilarCards([1, 0]).map(candidate => candidate.cardId)).toEqual([
      "stable",
    ])
  })

  it("reindexes the same card version fresh in a new model generation", () => {
    const retriever = createRetriever()
    const card = { id: "card", versionId: "same-version", domain: "example.com", text: "Card" }
    retriever.indexCard(card, { model: "embedding-a", vector: [1, 0] })

    expect(retriever.indexCard(card, { model: "embedding-b", vector: [0, 1] })).toEqual({
      status: "ready",
    })
    expect(
      retriever.findSimilarCards([0, 1], { model: "embedding-b" }).map(result => result.cardId),
    ).toEqual(["card"])
  })

  it("cleans legacy stale physical rows on construction before Top-K retrieval", () => {
    const database = new Database(":memory:")
    databases.push(database)
    const first = new KnowledgeRetriever(database)
    first.indexCard(
      { id: "stale", versionId: "stale-v1", domain: "example.com", text: "Stale" },
      { model: "embedding", vector: [1, 0] },
    )
    first.indexCard(
      { id: "fresh", versionId: "fresh-v1", domain: "example.com", text: "Fresh" },
      { model: "embedding", vector: [0.9, 0.4] },
    )
    database
      .prepare("UPDATE knowledge_embedding_metadata SET stale=1 WHERE source_id='stale'")
      .run()

    const reopened = new KnowledgeRetriever(database)

    expect(
      reopened
        .findSimilarCards([1, 0], { threshold: 0.5, topK: 1 })
        .map(candidate => candidate.cardId),
    ).toEqual(["fresh"])
    expect(
      database.prepare("SELECT count(*) count FROM knowledge_card_embedding_items").get(),
    ).toEqual({ count: 1 })
  })

  it("binds requested Top-K instead of the physical row count after stale cleanup", () => {
    const database = new Database(":memory:")
    databases.push(database)
    const initial = new KnowledgeRetriever(database)
    for (let index = 0; index < 20; index++)
      initial.indexCard(
        {
          id: `card-${index}`,
          versionId: `version-${index}`,
          domain: "example.com",
          text: `Card ${index}`,
        },
        { model: "embedding", vector: [1, index / 100] },
      )
    database
      .prepare(
        "UPDATE knowledge_embedding_metadata SET stale=1 WHERE source_id IN ('card-0','card-1','card-2','card-3','card-4','card-5','card-6','card-7','card-8','card-9')",
      )
      .run()

    let boundK: unknown
    const connection = new Proxy(database, {
      get(target, property) {
        if (property !== "prepare") {
          const value = Reflect.get(target, property, target)
          return typeof value === "function" ? value.bind(target) : value
        }
        return (sql: string) => {
          const statement = target.prepare(sql)
          if (!sql.includes("v.embedding MATCH")) return statement
          return new Proxy(statement, {
            get(statementTarget, statementProperty) {
              if (statementProperty !== "all") {
                const value = Reflect.get(statementTarget, statementProperty, statementTarget)
                return typeof value === "function" ? value.bind(statementTarget) : value
              }
              return (...parameters: unknown[]) => {
                boundK = parameters[2]
                return statementTarget.all(...parameters)
              }
            },
          })
        }
      },
    }) as Database.Database
    const reopened = new KnowledgeRetriever(connection)

    expect(reopened.findSimilarCards([1, 0], { threshold: 0.5, topK: 2 })).toHaveLength(2)
    expect(boundK).toBe(2)
    expect(reopened.findSimilarCards([1, 0])).toHaveLength(5)
    expect(boundK).toBe(5)
    expect(
      database.prepare("SELECT count(*) count FROM knowledge_card_embedding_items").get(),
    ).toEqual({ count: 10 })
  })

  it("starts a new physical generation when dimensions change", () => {
    const retriever = createRetriever()
    retriever.indexCard(
      { id: "old", versionId: "old-v1", domain: "old.example", text: "Old" },
      { model: "embedding", vector: [1, 0] },
    )

    expect(
      retriever.indexCard(
        { id: "fresh", versionId: "fresh-v1", domain: "new.example", text: "Fresh" },
        { model: "embedding", vector: [1, 0, 0] },
      ),
    ).toEqual({ status: "ready" })
    expect(retriever.findSimilarCards([1, 0, 0]).map(candidate => candidate.cardId)).toEqual([
      "fresh",
    ])
  })

  it("defaults retrieval to similarity 0.82 and Top-K 5", () => {
    const retriever = createRetriever()
    const fixtures: Array<[string, number[]]> = [
      ["one", [1, 0]],
      ["two", [0.99, 0.1]],
      ["three", [0.98, 0.2]],
      ["four", [0.97, 0.24]],
      ["five", [0.96, 0.28]],
      ["six", [0.95, 0.31]],
      ["below", [0, 1]],
    ]
    fixtures.forEach(([id, vector]) =>
      retriever.indexCard(
        { id, versionId: `${id}-v1`, domain: "example.com", text: id },
        { model: "embedding", vector },
      ),
    )

    expect(retriever.findSimilarCards([1, 0]).map(candidate => candidate.cardId)).toEqual([
      "one",
      "two",
      "three",
      "four",
      "five",
    ])
  })

  it("validates vector and query bounds before changing index state", () => {
    const database = new Database(":memory:")
    databases.push(database)
    const retriever = new KnowledgeRetriever(database)
    const card = { id: "card", versionId: "v1", domain: "example.com", text: "Card" }

    expect(() => retriever.indexCard(card, { model: "embedding", vector: [] })).toThrow()
    expect(() =>
      retriever.indexCard(card, {
        model: "embedding",
        vector: Array(MAX_EMBEDDING_DIMENSIONS + 1).fill(0),
      }),
    ).toThrow()
    expect(() => retriever.indexCard(card, { model: "embedding", vector: [Number.NaN] })).toThrow()
    expect(
      database.prepare("SELECT 1 FROM knowledge_vector_config WHERE id=1").get(),
    ).toBeUndefined()
    expect(
      database
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='knowledge_card_vectors'",
        )
        .get(),
    ).toBeUndefined()

    retriever.indexCard(card, { model: "embedding", vector: [1, 0] })
    for (const options of [
      { threshold: 0 },
      { threshold: 1.01 },
      { topK: 0 },
      { topK: 51 },
      { topK: 1.5 },
    ])
      expect(() => retriever.findSimilarCards([1, 0], options)).toThrow()
    expect(() => retriever.findSimilarCards([], { model: "other" })).toThrow()
    expect(
      database
        .prepare(
          "SELECT stale FROM knowledge_embedding_metadata WHERE source_type='card' AND source_id='card'",
        )
        .get(),
    ).toEqual({ stale: 0 })
  })

  it("loads sqlite-vec only once for the same SQLite connection", () => {
    const database = new Database(":memory:")
    databases.push(database)
    let loads = 0
    const loader = (connection: Database.Database) => {
      loads++
      sqliteVec.load(connection)
    }

    new KnowledgeRetriever(database, loader)
    new KnowledgeRetriever(database, loader)

    expect(loads).toBe(1)
  })

  it("indexes deterministic skill chunks and removes every version for a skill", () => {
    const retriever = createRetriever()
    const version = {
      id: "skill-version",
      skillId: "skill",
      files: { "SKILL.md": "One\n\nTwo" },
      contentHash: "skill-hash",
    }
    const chunks = chunkKnowledgeSkill(version)

    expect(
      retriever.indexSkill(version, {
        model: "embedding-a",
        vectors: chunks.map((_, index) => [1, index]),
      }),
    ).toEqual({ status: "ready", chunks: 2 })
    expect(retriever.removeSkill("skill")).toBe(2)
    expect(retriever.removeSkill("skill")).toBe(0)
  })

  it("retrieves related knowledge globally without letting the triggering Skill consume Top-K", () => {
    const retriever = createRetriever()
    retriever.indexSkill(
      {
        id: "trigger-version",
        skillId: "trigger",
        files: { "SKILL.md": "Trigger one\n\nTrigger two" },
        contentHash: "trigger-hash",
      },
      {
        model: "embedding",
        vectors: [
          [1, 0],
          [1, 0],
        ],
      },
    )
    retriever.indexSkill(
      {
        id: "related-version",
        skillId: "related-cross-domain",
        files: { "SKILL.md": "Related knowledge" },
        contentHash: "related-hash",
      },
      { model: "embedding", vectors: [[0.99, 0.1]] },
    )

    expect(
      retriever.findSimilarKnowledge([1, 0], {
        model: "embedding",
        threshold: 0.8,
        topK: 1,
        excludeSkillId: "trigger",
      }),
    ).toMatchObject([
      {
        skillId: "related-cross-domain",
        versionId: "related-version",
        path: "SKILL.md",
      },
    ])
  })

  it("accepts only a complete current-model deterministic Skill index", () => {
    const database = new Database(":memory:")
    databases.push(database)
    const retriever = new KnowledgeRetriever(database)
    const version = {
      id: "skill-version",
      skillId: "skill",
      files: { "SKILL.md": "One\n\nTwo" },
      contentHash: "skill-hash",
    }
    const chunks = chunkKnowledgeSkill(version)
    retriever.indexSkill(version, {
      model: "embedding-a",
      vectors: chunks.map((_, index) => [1, index]),
    })
    expect(retriever.hasCompleteSkillIndex(version, "embedding-a")).toBe(true)
    expect(retriever.hasCompleteSkillIndex(version, "embedding-b")).toBe(false)

    database
      .prepare("DELETE FROM knowledge_skill_embedding_items WHERE chunk_id=?")
      .run(chunks[0].id)
    expect(retriever.hasCompleteSkillIndex(version, "embedding-a")).toBe(false)

    retriever.indexSkill(version, {
      model: "embedding-a",
      vectors: chunks.map((_, index) => [1, index]),
    })
    database
      .prepare(
        "UPDATE knowledge_embedding_metadata SET content_hash='wrong' WHERE source_type='skill' AND source_id=?",
      )
      .run(version.skillId)
    expect(retriever.hasCompleteSkillIndex(version, "embedding-a")).toBe(false)
  })
})
