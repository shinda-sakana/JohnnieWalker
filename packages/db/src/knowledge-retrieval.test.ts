import Database from "better-sqlite3"
import { afterEach, describe, expect, it } from "vitest"
import { KnowledgeRetriever, chunkKnowledgeSkill, cosineDistanceLimit } from "./knowledge-retrieval"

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

  it("returns stale without querying or mixing an incompatible model or dimension", () => {
    const database = new Database(":memory:")
    databases.push(database)
    const retriever = new KnowledgeRetriever(database)
    retriever.indexCard(
      { id: "card", versionId: "card-v1", domain: "example.com", text: "Card" },
      { model: "embedding-a", vector: [1, 0] },
    )

    const wrongModel = retriever.findSimilarCards([1, 0], {
      model: "embedding-b",
      threshold: 0,
      topK: 5,
    })
    const wrongDimension = retriever.findSimilarCards([1, 0, 0], {
      model: "embedding-a",
      threshold: 0,
      topK: 5,
    })

    expect(wrongModel.status).toBe("stale")
    expect(wrongModel).toHaveLength(0)
    expect(wrongDimension.status).toBe("stale")
    expect(wrongDimension).toHaveLength(0)
    expect(
      database
        .prepare(
          "SELECT embedding_model model,dimensions,stale FROM knowledge_embedding_metadata WHERE source_type='card' AND source_id='card'",
        )
        .get(),
    ).toEqual({ model: "embedding-a", dimensions: 2, stale: 1 })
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
})
