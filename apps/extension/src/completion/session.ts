import {
  buildTrie,
  consumeText,
  listCompleteCandidates,
  mergeCandidates,
  needsExpansion,
  selectCandidate,
  type CompleteCandidate,
  type TrieNode,
} from "./trie"
import type { StreamingCandidate } from "./streaming-trie"
import type { PreparationStage } from "./popup"

export type CompletionState = {
  phase: "idle" | "waiting" | "requesting" | "showing" | "backoff"
  anchor?: string
  revision: number
  composing: boolean
  committedText: string
  trie?: TrieNode
  highlightedEdgeId?: string
  failureCount: number
  streamCandidates?: StreamingCandidate[]
  pendingSelection?: { root: TrieNode; text: string; edgeId: string }
}

export type CompletionEffect =
  | { type: "schedule-prediction"; delayMs: number }
  | { type: "cancel-prediction" }
  | { type: "request-prediction"; anchor: string; revision: number }
  | { type: "render-loading"; stage: PreparationStage }
  | { type: "insert-text"; text: string; edgeId: string }
  | {
      type: "render-popup"
      candidates: Array<CompleteCandidate & { selectable?: boolean; generating?: boolean }>
      highlightedEdgeId?: string
    }
  | { type: "close-popup" }

export type CompletionEvent =
  | { type: "anchor-changed"; anchor: string }
  | { type: "external-input-matched"; text: string; anchor: string }
  | { type: "external-input-mismatched"; anchor?: string }
  | { type: "prediction-timer-elapsed" }
  | {
      type: "prediction-succeeded"
      anchor: string
      revision: number
      candidates: string[]
    }
  | { type: "prediction-failed"; streamCandidates?: StreamingCandidate[] }
  | { type: "stream-candidates-updated"; candidates: StreamingCandidate[] }
  | { type: "preparation-stage"; stage: PreparationStage }
  | { type: "composition-started" }
  | { type: "composition-ended" }
  | { type: "digit-pressed"; digit: 1 | 2 | 3 }
  | { type: "move-highlight"; direction: -1 | 1 }
  | { type: "confirm-highlighted" }
  | { type: "pointer-selected"; edgeId: string }
  | { type: "insertion-succeeded"; anchor: string }
  | { type: "insertion-failed" }
  | { type: "escape-pressed" }
  | { type: "deactivated" }

export function initialCompletionState(): CompletionState {
  return {
    phase: "idle",
    revision: 0,
    composing: false,
    committedText: "",
    failureCount: 0,
  }
}

const close = (state: CompletionState): CompletionState => ({
  ...state,
  phase: "idle",
  trie: undefined,
  highlightedEdgeId: undefined,
  pendingSelection: undefined,
})

function choose(state: CompletionState, edgeId: string) {
  if (!state.trie || state.phase !== "showing" || state.composing)
    return { state, effects: [] as CompletionEffect[] }
  const streamed = state.streamCandidates?.find(candidate => candidate.id === edgeId)
  if (streamed && !streamed.selectable) return { state, effects: [] as CompletionEffect[] }
  const selected = streamed
    ? (() => {
        const consumed = consumeText(state.trie!, streamed.text)
        if (!consumed.matched) throw new Error("Streamed completion candidate is missing from trie")
        return { insertedText: streamed.text, root: consumed.root }
      })()
    : selectCandidate(state.trie, edgeId)
  return {
    state: {
      ...state,
      revision: state.revision + 1,
      pendingSelection: { root: selected.root, text: selected.insertedText, edgeId },
    },
    effects: [
      {
        type: "insert-text",
        text: selected.insertedText,
        edgeId,
      } satisfies CompletionEffect,
    ],
  }
}

function renderStream(state: CompletionState, candidates: StreamingCandidate[]) {
  const selectable = candidates.filter(candidate => candidate.selectable)
  const trie = selectable.length
    ? buildTrie(selectable.map(candidate => candidate.text))
    : state.trie
  const highlightedEdgeId = candidates.some(
    candidate => candidate.id === state.highlightedEdgeId && candidate.selectable,
  )
    ? state.highlightedEdgeId
    : candidates.find(candidate => candidate.selectable)?.id
  const endpoint = trie ?? buildTrie([])
  return {
    state: {
      ...state,
      phase: "showing" as const,
      trie,
      streamCandidates: candidates,
      highlightedEdgeId,
    },
    effects: [
      {
        type: "render-popup" as const,
        candidates: candidates.map(candidate => ({
          id: candidate.id,
          text: candidate.text,
          endpoint,
          bestRank: candidate.sourceRank,
          selectable: candidate.selectable,
          generating: !candidate.terminal,
        })),
        highlightedEdgeId,
      } satisfies CompletionEffect,
    ],
  }
}

function render(state: CompletionState, trie: TrieNode) {
  const candidates = listCompleteCandidates(trie)
  const highlightedEdgeId = candidates.some(candidate => candidate.id === state.highlightedEdgeId)
    ? state.highlightedEdgeId
    : candidates[0]?.id
  return {
    state: { ...state, phase: "showing" as const, trie, highlightedEdgeId },
    effects: [
      {
        type: "render-popup",
        candidates,
        highlightedEdgeId,
      } satisfies CompletionEffect,
    ],
  }
}

export function reduceCompletion(
  state: CompletionState,
  event: CompletionEvent,
): { state: CompletionState; effects: CompletionEffect[] } {
  switch (event.type) {
    case "anchor-changed": {
      const next = {
        ...initialCompletionState(),
        phase: "waiting" as const,
        anchor: event.anchor,
        revision: state.revision + 1,
      }
      return {
        state: next,
        effects: [
          { type: "cancel-prediction" },
          { type: "close-popup" },
          { type: "schedule-prediction", delayMs: 1_000 },
        ],
      }
    }
    case "external-input-mismatched": {
      const anchor = event.anchor ?? state.anchor
      const next = {
        ...state,
        phase: "waiting" as const,
        anchor,
        revision: state.revision + 1,
        committedText: "",
        trie: undefined,
        highlightedEdgeId: undefined,
        pendingSelection: undefined,
      }
      return {
        state: next,
        effects: [
          { type: "cancel-prediction" },
          { type: "close-popup" },
          ...(anchor && !state.composing
            ? ([{ type: "schedule-prediction", delayMs: 1_000 }] as CompletionEffect[])
            : []),
        ],
      }
    }
    case "external-input-matched": {
      const consumed = state.trie
        ? consumeText(state.trie, event.text)
        : { matched: false as const }
      if (!consumed.matched)
        return reduceCompletion(state, {
          type: "external-input-mismatched",
          anchor: event.anchor,
        })
      const next = {
        ...state,
        anchor: event.anchor,
        revision: state.revision + 1,
        committedText: state.committedText + event.text,
        trie: consumed.root,
        highlightedEdgeId: undefined,
        pendingSelection: undefined,
      }
      const shown = render(next, consumed.root)
      return {
        state: shown.state,
        effects: [
          ...shown.effects,
          ...(needsExpansion(consumed.root)
            ? ([
                {
                  type: "request-prediction",
                  anchor: event.anchor,
                  revision: next.revision,
                },
              ] as CompletionEffect[])
            : []),
        ],
      }
    }
    case "prediction-timer-elapsed":
      if (!state.anchor || state.composing) return { state, effects: [] }
      return {
        state: { ...state, phase: "requesting" },
        effects: [
          ...(!state.trie ? ([{ type: "render-loading", stage: "document-structure" }] as CompletionEffect[]) : []),
          {
            type: "request-prediction",
            anchor: state.anchor,
            revision: state.revision,
          },
        ],
      }
    case "prediction-succeeded":
      if (event.anchor !== state.anchor || event.revision !== state.revision)
        return { state, effects: [] }
      return render(
        { ...state, failureCount: 0, streamCandidates: undefined },
        state.trie ? mergeCandidates(state.trie, event.candidates) : buildTrie(event.candidates),
      )
    case "stream-candidates-updated":
      return renderStream(state, event.candidates)
    case "preparation-stage":
      return state.trie
        ? { state, effects: [] }
        : { state, effects: [{ type: "render-loading", stage: event.stage }] }
    case "prediction-failed": {
      const usableStreamCandidates = event.streamCandidates?.filter(
        candidate => candidate.terminal && candidate.selectable,
      )
      if (usableStreamCandidates?.length)
        return renderStream(state, usableStreamCandidates)
      if (state.trie && listCompleteCandidates(state.trie).length)
        return render({ ...state, streamCandidates: undefined }, state.trie)
      const failureCount = Math.min(state.failureCount + 1, 4)
      return {
        state: {
          ...state,
          phase: "backoff",
          failureCount,
          streamCandidates: undefined,
          highlightedEdgeId: undefined,
        },
        effects: [
          { type: "close-popup" },
          {
            type: "schedule-prediction",
            delayMs: Math.min(8_000, 1_000 * 2 ** (failureCount - 1)),
          },
        ],
      }
    }
    case "composition-started":
      return {
        state: { ...state, phase: "idle", composing: true, revision: state.revision + 1 },
        effects: [{ type: "cancel-prediction" }, { type: "close-popup" }],
      }
    case "composition-ended": {
      const next = { ...state, composing: false }
      if (state.trie) return render(next, state.trie)
      return {
        state: { ...next, phase: "waiting" },
        effects: state.anchor ? [{ type: "schedule-prediction", delayMs: 1_000 }] : [],
      }
    }
    case "digit-pressed": {
      if (state.streamCandidates) {
        const candidate = state.streamCandidates.filter(item => item.selectable)[event.digit - 1]
        return candidate ? choose(state, candidate.id) : { state, effects: [] }
      }
      const candidate = state.trie ? listCompleteCandidates(state.trie)[event.digit - 1] : undefined
      return candidate ? choose(state, candidate.id) : { state, effects: [] }
    }
    case "move-highlight": {
      if (!state.trie || state.phase !== "showing" || state.composing) return { state, effects: [] }
      const candidates = state.streamCandidates
        ? state.streamCandidates.filter(candidate => candidate.selectable)
        : listCompleteCandidates(state.trie)
      if (!candidates.length) return { state, effects: [] }
      const current = candidates.findIndex(candidate => candidate.id === state.highlightedEdgeId)
      const nextIndex =
        current === -1
          ? event.direction === 1
            ? 0
            : candidates.length - 1
          : (current + event.direction + candidates.length) % candidates.length
      const next = { ...state, highlightedEdgeId: candidates[nextIndex].id }
      return state.streamCandidates
        ? renderStream(next, state.streamCandidates)
        : render(next, state.trie)
    }
    case "confirm-highlighted":
      return state.highlightedEdgeId
        ? choose(state, state.highlightedEdgeId)
        : { state, effects: [] }
    case "pointer-selected":
      return choose(state, event.edgeId)
    case "insertion-succeeded": {
      if (!state.anchor || !state.pendingSelection) return { state, effects: [] }
      const trie = state.pendingSelection.root
      const committedText = state.committedText + state.pendingSelection.text
      const shown = render(
        {
          ...state,
          anchor: event.anchor,
          committedText,
          pendingSelection: undefined,
          highlightedEdgeId: undefined,
          streamCandidates: undefined,
        },
        trie,
      )
      return {
        state: shown.state,
        effects: [
          ...shown.effects,
          {
            type: "request-prediction",
            anchor: event.anchor,
            revision: state.revision,
          },
        ],
      }
    }
    case "insertion-failed":
      return {
        state: close(state),
        effects: [{ type: "cancel-prediction" }, { type: "close-popup" }],
      }
    case "escape-pressed":
      return { state: close(state), effects: [{ type: "close-popup" }] }
    case "deactivated":
      return {
        state: { ...initialCompletionState(), revision: state.revision + 1 },
        effects: [{ type: "cancel-prediction" }, { type: "close-popup" }],
      }
  }
}
