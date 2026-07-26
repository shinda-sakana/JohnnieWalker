import { describe, expect, it } from "vitest"
import { initialCompletionState, reduceCompletion } from "./session"
import { buildTrie } from "./trie"
import { createStreamingTrieAssembler } from "./streaming-trie"

const candidates = [
  "风险同步登记并明确负责人",
  "先确认关键假设和验收边界",
  "项目进入验证阶段后安排回归测试",
  "同步整理变更记录和发布计划",
]

describe("completion session", () => {
  it("enters document preparation when the idle timer elapses", () => {
    const state = { ...initialCompletionState(), phase: "waiting" as const, anchor: "a" }
    const result = reduceCompletion(state, { type: "prediction-timer-elapsed" })
    expect(result.effects).toContainEqual({ type: "render-loading", stage: "document-structure" })
  })
  it("waits one second after a new anchor and requests the matching revision", () => {
    const anchored = reduceCompletion(initialCompletionState(), {
      type: "anchor-changed",
      anchor: "editor:1",
    })
    expect(anchored.effects).toContainEqual({ type: "schedule-prediction", delayMs: 1_000 })

    const elapsed = reduceCompletion(anchored.state, { type: "prediction-timer-elapsed" })
    expect(elapsed.effects[0]).toEqual({ type: "render-loading", stage: "document-structure" })
    expect(elapsed.effects).toContainEqual({
      type: "request-prediction",
      anchor: "editor:1",
      revision: 1,
    })
  })

  it("does not replace an existing trie with loading while expanding it", () => {
    const showing = showCandidates()
    const selected = reduceCompletion(showing, { type: "digit-pressed", digit: 1 })
    const inserted = reduceCompletion(selected.state, {
      type: "insertion-succeeded",
      anchor: "editor:after-insert",
    })

    expect(inserted.state.trie).toBeDefined()
    expect(inserted.effects).not.toContainEqual({ type: "render-loading" })
    expect(inserted.effects).toContainEqual({
      type: "request-prediction",
      anchor: "editor:after-insert",
      revision: showing.revision + 1,
    })
  })

  it("suppresses suggestion keys during composition and waits for the finalized delta", () => {
    const anchored = reduceCompletion(initialCompletionState(), {
      type: "anchor-changed",
      anchor: "editor:1",
    })
    const composing = reduceCompletion(anchored.state, { type: "composition-started" })
    expect(reduceCompletion(composing.state, { type: "digit-pressed", digit: 1 }).effects).toEqual(
      [],
    )
    const ended = reduceCompletion(composing.state, { type: "composition-ended" })
    expect(ended.state.composing).toBe(false)
    expect(ended.effects).toContainEqual({ type: "schedule-prediction", delayMs: 1_000 })
  })

  it("rejects stale responses and clears the trie after external input", () => {
    const showing = showCandidates()
    const stale = reduceCompletion(showing, {
      type: "prediction-succeeded",
      anchor: "old-anchor",
      revision: showing.revision,
      candidates,
    })
    expect(stale.state.trie).toBe(showing.trie)

    const changed = reduceCompletion(showing, {
      type: "external-input-mismatched",
      anchor: "editor:changed",
    })
    expect(changed.state.trie).toBeUndefined()
    expect(changed.state.revision).toBe(showing.revision + 1)
    expect(changed.effects).toContainEqual({ type: "cancel-prediction" })
  })

  it("consumes matching input locally until it reaches a branch point", () => {
    const showing = showSpecificCandidates(["项目验证", "项目交付"])
    const onPath = reduceCompletion(showing, {
      type: "external-input-matched",
      text: "项",
      anchor: "editor:after-item",
    })

    expect(onPath.state.trie).toBeDefined()
    expect(onPath.state.committedText).toBe("项")
    expect(onPath.state.revision).toBe(showing.revision + 1)
    expect(onPath.effects).not.toContainEqual(
      expect.objectContaining({ type: "request-prediction" }),
    )

    const atBranch = reduceCompletion(onPath.state, {
      type: "external-input-matched",
      text: "目",
      anchor: "editor:after-project",
    })
    expect(atBranch.effects).toContainEqual({
      type: "request-prediction",
      anchor: "editor:after-project",
      revision: showing.revision + 2,
    })
  })

  it("renders complete remaining candidates after matching manual input", () => {
    const showing = showSpecificCandidates(["project alpha ending", "project beta ending"])
    const matched = reduceCompletion(showing, {
      type: "external-input-matched",
      text: "project ",
      anchor: "editor:after-prefix",
    })

    expect(matched.effects).toContainEqual(
      expect.objectContaining({
        type: "render-popup",
        candidates: [
          expect.objectContaining({ text: "alpha ending" }),
          expect.objectContaining({ text: "beta ending" }),
        ],
      }),
    )
  })

  it("treats mismatch and an empty trie as delayed reprediction", () => {
    const showing = showSpecificCandidates(["项目验证", "项目交付"])
    const mismatch = reduceCompletion(showing, {
      type: "external-input-matched",
      text: "错",
      anchor: "editor:mismatch",
    })
    expect(mismatch.state.trie).toBeUndefined()
    expect(mismatch.effects).toContainEqual({ type: "schedule-prediction", delayMs: 1_000 })

    const empty = reduceCompletion(
      reduceCompletion(initialCompletionState(), { type: "anchor-changed", anchor: "empty" }).state,
      { type: "external-input-matched", text: "新", anchor: "empty:after" },
    )
    expect(empty.state.trie).toBeUndefined()
    expect(empty.effects).toContainEqual({ type: "schedule-prediction", delayMs: 1_000 })
  })

  it("lets arrows reach the fourth recommendation and Enter inserts it in full", () => {
    let state = showCandidates()
    state = reduceCompletion(state, { type: "move-highlight", direction: 1 }).state
    state = reduceCompletion(state, { type: "move-highlight", direction: 1 }).state
    state = reduceCompletion(state, { type: "move-highlight", direction: 1 }).state
    const confirmed = reduceCompletion(state, { type: "confirm-highlighted" })

    expect(confirmed.effects[0]).toMatchObject({
      type: "insert-text",
      text: "先确认关键假设和验收边界",
    })
  })

  it("maps digits to the first three complete recommendations and preserves the terminal after insertion", () => {
    const showing = showCandidates()
    const selected = reduceCompletion(showing, { type: "digit-pressed", digit: 1 })
    const inserted = reduceCompletion(selected.state, {
      type: "insertion-succeeded",
      anchor: "editor:after-insert",
    })

    expect(selected.effects[0]).toMatchObject({
      type: "insert-text",
      text: "项目进入验证阶段后安排回归测试",
    })
    expect(inserted.state.trie?.id).not.toBe("root")
    expect(inserted.state.committedText).toBe("项目进入验证阶段后安排回归测试")
    expect(inserted.state.anchor).toBe("editor:after-insert")
    expect(inserted.effects).toContainEqual({
      type: "request-prediction",
      anchor: "editor:after-insert",
      revision: showing.revision + 1,
    })
  })

  it("closes and cancels on Escape or deactivation", () => {
    const showing = showCandidates()
    expect(reduceCompletion(showing, { type: "escape-pressed" }).state.phase).toBe("idle")
    expect(reduceCompletion(showing, { type: "deactivated" }).effects).toEqual([
      { type: "cancel-prediction" },
      { type: "close-popup" },
    ])
  })

  it("renders streamed previews but selects only terminal candidates", () => {
    const anchored = reduceCompletion(initialCompletionState(), {
      type: "anchor-changed",
      anchor: "editor:1",
    }).state
    const preview = reduceCompletion(anchored, {
      type: "stream-candidates-updated",
      candidates: [{ id: "c1", text: "draft", terminal: false, selectable: false, sourceRank: 0 }],
    })
    expect(preview.effects[0]).toMatchObject({
      type: "render-popup",
      candidates: [expect.objectContaining({ id: "c1", selectable: false })],
    })
    expect(
      reduceCompletion(preview.state, { type: "pointer-selected", edgeId: "c1" }).effects,
    ).toEqual([])

    const text = "a".repeat(50)
    const terminal = reduceCompletion(preview.state, {
      type: "stream-candidates-updated",
      candidates: [{ id: "c1", text, terminal: true, selectable: true, sourceRank: 0 }],
    })
    expect(
      reduceCompletion(terminal.state, { type: "pointer-selected", edgeId: "c1" }).effects[0],
    ).toMatchObject({ type: "insert-text", text })
  })

  it("maps digit shortcuts to the first three selectable stream rows", () => {
    const base = {
      ...initialCompletionState(),
      phase: "showing" as const,
      trie: buildTrie(["ready"]),
      highlightedEdgeId: "preview",
      streamCandidates: [
        { id: "preview", text: "draft", terminal: false, selectable: false, sourceRank: 0 },
        { id: "ready", text: "ready", terminal: true, selectable: true, sourceRank: 1 },
      ],
    }

    const result = reduceCompletion(base, { type: "digit-pressed", digit: 1 })

    expect(result.effects).toEqual([{ type: "insert-text", text: "ready", edgeId: "ready" }])
  })

  it("navigates only selectable streamed rows without hiding generating previews", () => {
    const anchored = reduceCompletion(initialCompletionState(), {
      type: "anchor-changed",
      anchor: "editor:1",
    }).state
    const streamed = reduceCompletion(anchored, {
      type: "stream-candidates-updated",
      candidates: [
        { id: "preview", text: "drafting", terminal: false, selectable: false, sourceRank: 0 },
        { id: "ready-1", text: "ready one", terminal: true, selectable: true, sourceRank: 1 },
        { id: "ready-2", text: "ready two", terminal: true, selectable: true, sourceRank: 2 },
      ],
    })

    const moved = reduceCompletion(streamed.state, { type: "move-highlight", direction: 1 })
    const rendered = moved.effects[0]

    expect(moved.state.highlightedEdgeId).toBe("ready-2")
    expect(rendered).toMatchObject({
      type: "render-popup",
      highlightedEdgeId: "ready-2",
      candidates: [
        expect.objectContaining({
          id: "preview",
          selectable: false,
          generating: true,
        }),
        expect.objectContaining({ id: "ready-1", selectable: true, generating: false }),
        expect.objectContaining({ id: "ready-2", selectable: true, generating: false }),
      ],
    })

    const wrapped = reduceCompletion(moved.state, { type: "move-highlight", direction: 1 })
    expect(wrapped.state.highlightedEdgeId).toBe("ready-1")
  })

  it("navigates terminal streamed rows in immutable source order", () => {
    const assembler = createStreamingTrieAssembler()
    for (const [id, text] of [
      ["seed", "long seed text"],
      ["branch-1", "x"],
      ["branch-2", "medium"],
    ]) {
      assembler.apply({ type: "candidate-start", candidateId: id, baseRevision: 1 }, 1)
      assembler.apply({ type: "append", candidateId: id, sequence: 1, text }, 1)
      assembler.apply({ type: "terminal", candidateId: id, sequence: 2 }, 1)
    }
    const base = {
      ...initialCompletionState(),
      phase: "showing" as const,
      trie: buildTrie(["ready"]),
      highlightedEdgeId: "seed",
      streamCandidates: assembler.list(),
    }

    const moved = reduceCompletion(base, { type: "move-highlight", direction: 1 })
    expect(moved.state.highlightedEdgeId).toBe("branch-1")
    const movedAgain = reduceCompletion(moved.state, { type: "move-highlight", direction: 1 })
    expect(movedAgain.state.highlightedEdgeId).toBe("branch-2")
  })

  it("keeps terminal streamed candidates visible when transport fails", () => {
    const anchored = reduceCompletion(initialCompletionState(), {
      type: "anchor-changed",
      anchor: "editor:1",
    }).state
    const streamed = reduceCompletion(anchored, {
      type: "stream-candidates-updated",
      candidates: [
        { id: "seed", text: "ready seed", terminal: true, selectable: true, sourceRank: 0 },
        { id: "preview", text: "unfinished", terminal: false, selectable: false, sourceRank: 1 },
        { id: "branch", text: "ready branch", terminal: true, selectable: true, sourceRank: 2 },
      ],
    })

    const failed = reduceCompletion(streamed.state, {
      type: "prediction-failed",
      streamCandidates: streamed.state.streamCandidates,
    })

    expect(failed.state.phase).toBe("showing")
    expect(failed.state.streamCandidates?.map(candidate => candidate.id)).toEqual([
      "seed",
      "branch",
    ])
    expect(failed.effects).toEqual([
      expect.objectContaining({
        type: "render-popup",
        candidates: [
          expect.objectContaining({ id: "seed", selectable: true }),
          expect.objectContaining({ id: "branch", selectable: true }),
        ],
      }),
    ])
  })

  it("clears incomplete-only stream state when transport fails", () => {
    const anchored = reduceCompletion(initialCompletionState(), {
      type: "anchor-changed",
      anchor: "editor:1",
    }).state
    const streamed = reduceCompletion(anchored, {
      type: "stream-candidates-updated",
      candidates: [
        { id: "preview", text: "unfinished", terminal: false, selectable: false, sourceRank: 0 },
      ],
    })

    const failed = reduceCompletion(streamed.state, {
      type: "prediction-failed",
      streamCandidates: streamed.state.streamCandidates,
    })

    expect(failed.state.phase).toBe("backoff")
    expect(failed.state.streamCandidates).toBeUndefined()
    expect(failed.effects).toContainEqual({ type: "close-popup" })
  })

  it("retains consumed trie suffixes when the current stream has no survivors", () => {
    const anchored = reduceCompletion(initialCompletionState(), {
      type: "anchor-changed",
      anchor: "editor:1",
    }).state
    const streamed = reduceCompletion(anchored, {
      type: "stream-candidates-updated",
      candidates: [
        { id: "seed", text: "ab", terminal: true, selectable: true, sourceRank: 0 },
        { id: "branch", text: "ac", terminal: true, selectable: true, sourceRank: 1 },
      ],
    })
    const consumed = reduceCompletion(streamed.state, {
      type: "external-input-matched",
      text: "a",
      anchor: "editor:2",
    })

    const failed = reduceCompletion(consumed.state, {
      type: "prediction-failed",
      streamCandidates: [],
    })

    expect(failed.state.phase).toBe("showing")
    expect(failed.state.streamCandidates).toBeUndefined()
    expect(failed.effects[0]).toMatchObject({
      type: "render-popup",
      candidates: expect.arrayContaining([
        expect.objectContaining({ text: "b" }),
        expect.objectContaining({ text: "c" }),
      ]),
    })
    const rendered = failed.effects[0]
    if (rendered.type !== "render-popup") throw new Error("Expected suffix popup")
    const suffix = rendered.candidates.find(candidate => candidate.text === "b")
    expect(suffix).toBeDefined()
    expect(
      reduceCompletion(failed.state, { type: "pointer-selected", edgeId: suffix!.id }).effects,
    ).toEqual([{ type: "insert-text", text: "b", edgeId: suffix!.id }])
  })

  it("does not restore stale stream rows when both current survivors and trie are empty", () => {
    const stale = {
      ...initialCompletionState(),
      phase: "showing" as const,
      anchor: "editor:1",
      trie: buildTrie([]),
      streamCandidates: [
        { id: "old", text: "full old candidate", terminal: true, selectable: true, sourceRank: 0 },
      ],
    }

    const failed = reduceCompletion(stale, {
      type: "prediction-failed",
      streamCandidates: [],
    })

    expect(failed.state.phase).toBe("backoff")
    expect(failed.state.streamCandidates).toBeUndefined()
    expect(failed.effects).toContainEqual({ type: "close-popup" })
  })

  it("retains only explicitly supplied current-family terminal survivors", () => {
    const anchored = reduceCompletion(initialCompletionState(), {
      type: "anchor-changed",
      anchor: "editor:1",
    }).state
    const stale = reduceCompletion(anchored, {
      type: "stream-candidates-updated",
      candidates: [
        { id: "old", text: "full old candidate", terminal: true, selectable: true, sourceRank: 0 },
      ],
    }).state
    const current = [
      { id: "new", text: "current candidate", terminal: true, selectable: true, sourceRank: 0 },
    ]

    const failed = reduceCompletion(stale, {
      type: "prediction-failed",
      streamCandidates: current,
    })

    expect(failed.state.phase).toBe("showing")
    expect(failed.state.streamCandidates).toEqual(current)
    expect(failed.effects[0]).toMatchObject({
      type: "render-popup",
      candidates: [expect.objectContaining({ id: "new", text: "current candidate" })],
    })
  })
})

function showCandidates() {
  return showSpecificCandidates(candidates)
}

function showSpecificCandidates(values: string[]) {
  const anchored = reduceCompletion(initialCompletionState(), {
    type: "anchor-changed",
    anchor: "editor:1",
  }).state
  const requesting = reduceCompletion(anchored, { type: "prediction-timer-elapsed" }).state
  return reduceCompletion(requesting, {
    type: "prediction-succeeded",
    anchor: "editor:1",
    revision: requesting.revision,
    candidates: values,
  }).state
}
