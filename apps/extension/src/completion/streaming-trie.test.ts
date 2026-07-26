import { describe, expect, it } from "vitest"
import { createStreamingTrieAssembler } from "./streaming-trie"

describe("streaming trie assembler", () => {
  it("builds previews and makes only valid terminal candidates selectable", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "c1", baseRevision: 1 }, 1)
    assembler.apply({ type: "append", candidateId: "c1", sequence: 1, text: "候选".repeat(10) }, 1)
    expect(assembler.list()).toEqual([
      expect.objectContaining({ id: "c1", terminal: false, selectable: false }),
    ])
    assembler.apply({ type: "append", candidateId: "c1", sequence: 2, text: "文本".repeat(15) }, 1)
    assembler.apply({ type: "terminal", candidateId: "c1", sequence: 3 }, 1)
    expect(assembler.list()[0]).toMatchObject({ terminal: true, selectable: true })
  })

  it("makes a non-empty short terminal candidate selectable", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "short", baseRevision: 1 }, 1)
    assembler.apply({ type: "append", candidateId: "short", sequence: 1, text: "简短推荐" }, 1)
    assembler.apply({ type: "terminal", candidateId: "short", sequence: 2 }, 1)

    expect(assembler.list()[0]).toMatchObject({
      id: "short",
      text: "简短推荐",
      terminal: true,
      selectable: true,
    })
  })

  it("keeps a fork preview visible and disabled until its terminal arrives", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "seed", baseRevision: 1 }, 1)
    assembler.apply({ type: "append", candidateId: "seed", sequence: 1, text: "shared seed" }, 1)
    assembler.apply({ type: "terminal", candidateId: "seed", sequence: 2 }, 1)
    assembler.apply(
      { type: "fork", candidateId: "branch-1", parentCandidateId: "seed", forkOffset: 7 },
      1,
    )
    assembler.apply({ type: "append", candidateId: "branch-1", sequence: 1, text: "preview" }, 1)

    expect(assembler.list().find(candidate => candidate.id === "branch-1")).toMatchObject({
      text: "shared preview",
      terminal: false,
      selectable: false,
    })

    assembler.apply({ type: "terminal", candidateId: "branch-1", sequence: 2 }, 1)
    expect(assembler.list().find(candidate => candidate.id === "branch-1")).toMatchObject({
      terminal: true,
      selectable: true,
    })
  })

  it("forks at Unicode code-point offsets and ignores duplicate sequences", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "c1", baseRevision: 2 }, 2)
    assembler.apply({ type: "append", candidateId: "c1", sequence: 1, text: "甲😀乙共同前缀" }, 2)
    assembler.apply({ type: "append", candidateId: "c1", sequence: 1, text: "duplicate" }, 2)
    assembler.apply({ type: "fork", candidateId: "c2", parentCandidateId: "c1", forkOffset: 3 }, 2)
    assembler.apply({ type: "append", candidateId: "c2", sequence: 1, text: "新分支" }, 2)
    expect(assembler.list().find(item => item.id === "c1")?.text).toBe("甲😀乙共同前缀")
    expect(assembler.list().find(item => item.id === "c2")?.text).toBe("甲😀乙新分支")
  })

  it("retains mappable candidates after matched input pruning", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "c1", baseRevision: 1 }, 1)
    assembler.apply({ type: "append", candidateId: "c1", sequence: 1, text: "project alpha" }, 1)
    assembler.apply({ type: "candidate-start", candidateId: "c2", baseRevision: 1 }, 1)
    assembler.apply({ type: "append", candidateId: "c2", sequence: 1, text: "different" }, 1)
    assembler.pruneByConsumedText("project ")
    assembler.apply({ type: "append", candidateId: "c1", sequence: 2, text: " ending" }, 1)
    expect(assembler.list().map(item => item.text)).toEqual(["alpha ending"])
  })
})
