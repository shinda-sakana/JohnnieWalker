import {
  streamedCandidateSafetyCapCodePoints,
  type CompletionStreamEvent,
} from "@browser-distill/shared"

export type StreamingCandidate = {
  id: string
  text: string
  terminal: boolean
  selectable: boolean
  sourceRank: number
}

type CandidateState = StreamingCandidate & {
  nextSequence: number
  pending: Map<number, string | null>
  retained: boolean
  consumedCodePoints: number
}

export function createStreamingTrieAssembler(options: { reorderLimit?: number } = {}) {
  const candidates = new Map<string, CandidateState>()
  const reorderLimit = options.reorderLimit ?? 8
  let nextRank = 0

  const drain = (candidate: CandidateState) => {
    while (candidate.pending.has(candidate.nextSequence)) {
      const value = candidate.pending.get(candidate.nextSequence)!
      candidate.pending.delete(candidate.nextSequence)
      if (value === null) {
        candidate.terminal = true
        const length = Array.from(candidate.text).length
        candidate.selectable =
          length > 0 && length <= streamedCandidateSafetyCapCodePoints
      } else candidate.text += value
      candidate.nextSequence++
    }
  }

  return {
    apply(event: CompletionStreamEvent, currentRevision: number) {
      if (event.type === "candidate-start") {
        if (event.baseRevision !== currentRevision || candidates.has(event.candidateId))
          return false
        candidates.set(event.candidateId, {
          id: event.candidateId,
          text: "",
          terminal: false,
          selectable: false,
          sourceRank: nextRank++,
          nextSequence: 1,
          pending: new Map(),
          retained: true,
          consumedCodePoints: 0,
        })
        return true
      }
      if (event.type === "fork") {
        if (candidates.has(event.candidateId)) return false
        const parent = candidates.get(event.parentCandidateId)
        if (!parent?.retained) return false
        const relativeForkOffset = event.forkOffset - parent.consumedCodePoints
        const parentPoints = Array.from(parent.text)
        if (relativeForkOffset < 0 || relativeForkOffset > parentPoints.length) return false
        const prefix = parentPoints.slice(0, relativeForkOffset).join("")
        candidates.set(event.candidateId, {
          id: event.candidateId,
          text: prefix,
          terminal: false,
          selectable: false,
          sourceRank: nextRank++,
          nextSequence: 1,
          pending: new Map(),
          retained: true,
          consumedCodePoints: parent.consumedCodePoints,
        })
        return true
      }
      if (event.type === "append" || event.type === "terminal") {
        const candidate = candidates.get(event.candidateId)
        if (!candidate?.retained || candidate.terminal || event.sequence < candidate.nextSequence)
          return false
        const pendingValue = event.type === "append" ? event.text : null
        if (candidate.pending.has(event.sequence)) {
          if (candidate.pending.get(event.sequence) === pendingValue) return false
          candidate.retained = false
          candidate.pending.clear()
          return true
        }
        if (event.sequence - candidate.nextSequence > reorderLimit) {
          candidate.retained = false
          candidate.pending.clear()
          return true
        }
        candidate.pending.set(event.sequence, pendingValue)
        drain(candidate)
        return true
      }
      if (event.type === "candidate-error") {
        const candidate = candidates.get(event.candidateId)
        if (candidate) candidate.retained = false
        return Boolean(candidate)
      }
      return false
    },
    pruneByConsumedText(text: string) {
      const consumedCodePoints = Array.from(text).length
      for (const candidate of candidates.values()) {
        if (!candidate.retained) continue
        if (!candidate.text.startsWith(text)) candidate.retained = false
        else {
          candidate.text = candidate.text.slice(text.length)
          candidate.consumedCodePoints += consumedCodePoints
        }
      }
    },
    list(): StreamingCandidate[] {
      return [...candidates.values()]
        .filter(candidate => candidate.retained)
        .map(({ id, text, terminal, selectable, sourceRank }) => ({
          id,
          text,
          terminal,
          selectable,
          sourceRank,
        }))
        .sort(
          (left, right) =>
            Array.from(right.text).length - Array.from(left.text).length ||
            left.sourceRank - right.sourceRank,
        )
    },
    reset() {
      candidates.clear()
      nextRank = 0
    },
  }
}
