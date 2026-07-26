import { describe, expect, it } from "vitest"
import { createStreamingTrieAssembler } from "./streaming-trie"

describe("streaming trie assembler", () => {
  it("keeps seed and branches in source order while their streamed lengths change", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "seed", baseRevision: 1 }, 1)
    assembler.apply({ type: "append", candidateId: "seed", sequence: 1, text: "long seed text" }, 1)
    assembler.apply({ type: "candidate-start", candidateId: "branch-1", baseRevision: 1 }, 1)
    assembler.apply({ type: "append", candidateId: "branch-1", sequence: 1, text: "x" }, 1)
    assembler.apply({ type: "candidate-start", candidateId: "branch-2", baseRevision: 1 }, 1)
    assembler.apply({ type: "append", candidateId: "branch-2", sequence: 1, text: "medium" }, 1)

    expect(assembler.list().map(candidate => candidate.id)).toEqual([
      "seed",
      "branch-1",
      "branch-2",
    ])

    assembler.apply({ type: "append", candidateId: "branch-1", sequence: 2, text: " grows longest" }, 1)
    expect(assembler.list().map(candidate => candidate.id)).toEqual([
      "seed",
      "branch-1",
      "branch-2",
    ])
  })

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

  it("makes a terminal candidate above the 100-point guidance selectable", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "long", baseRevision: 1 }, 1)
    assembler.apply({ type: "append", candidateId: "long", sequence: 1, text: "x".repeat(101) }, 1)
    assembler.apply({ type: "terminal", candidateId: "long", sequence: 2 }, 1)

    expect(assembler.list()[0]).toMatchObject({
      id: "long",
      terminal: true,
      selectable: true,
    })
  })

  it("keeps a terminal candidate beyond the pathological safety cap unselectable", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "pathological", baseRevision: 1 }, 1)
    assembler.apply({
      type: "append",
      candidateId: "pathological",
      sequence: 1,
      text: "x".repeat(600),
    }, 1)
    assembler.apply({
      type: "append",
      candidateId: "pathological",
      sequence: 2,
      text: "x".repeat(401),
    }, 1)
    assembler.apply({ type: "terminal", candidateId: "pathological", sequence: 3 }, 1)

    expect(assembler.list()[0]).toMatchObject({
      terminal: true,
      selectable: false,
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

  it("rebases late Unicode fork offsets after matching input is consumed", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "seed", baseRevision: 1 }, 1)
    assembler.apply({
      type: "append",
      candidateId: "seed",
      sequence: 1,
      text: "甲😀乙共同前缀",
    }, 1)
    assembler.apply({ type: "terminal", candidateId: "seed", sequence: 2 }, 1)

    assembler.pruneByConsumedText("甲😀")
    assembler.apply(
      { type: "fork", candidateId: "late", parentCandidateId: "seed", forkOffset: 3 },
      1,
    )
    assembler.apply({ type: "append", candidateId: "late", sequence: 1, text: "新分支" }, 1)

    expect(assembler.list().find(candidate => candidate.id === "late")?.text).toBe("乙新分支")
  })

  it("fails only the candidate whose sequence exceeds the reorder window", () => {
    const assembler = createStreamingTrieAssembler({ reorderLimit: 1 })
    assembler.apply({ type: "candidate-start", candidateId: "affected", baseRevision: 1 }, 1)
    assembler.apply({ type: "candidate-start", candidateId: "retained", baseRevision: 1 }, 1)

    expect(
      assembler.apply(
        { type: "append", candidateId: "affected", sequence: 3, text: "too far" },
        1,
      ),
    ).toBe(true)
    expect(assembler.list().map(candidate => candidate.id)).toEqual(["retained"])
  })

  it("ignores an equivalent duplicate sequence already buffered", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "candidate", baseRevision: 1 }, 1)
    assembler.apply(
      { type: "append", candidateId: "candidate", sequence: 2, text: " later" },
      1,
    )

    expect(
      assembler.apply(
        { type: "append", candidateId: "candidate", sequence: 2, text: " later" },
        1,
      ),
    ).toBe(false)
    assembler.apply({ type: "append", candidateId: "candidate", sequence: 1, text: "first" }, 1)
    expect(assembler.list()[0].text).toBe("first later")
  })

  it("fails only a candidate with a conflicting buffered duplicate", () => {
    const assembler = createStreamingTrieAssembler()
    assembler.apply({ type: "candidate-start", candidateId: "conflict", baseRevision: 1 }, 1)
    assembler.apply({ type: "candidate-start", candidateId: "retained", baseRevision: 1 }, 1)
    assembler.apply(
      { type: "append", candidateId: "conflict", sequence: 2, text: "original" },
      1,
    )

    expect(
      assembler.apply(
        { type: "append", candidateId: "conflict", sequence: 2, text: "different" },
        1,
      ),
    ).toBe(true)
    expect(assembler.list().map(candidate => candidate.id)).toEqual(["retained"])
  })
})
