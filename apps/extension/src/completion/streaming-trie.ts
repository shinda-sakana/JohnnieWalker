import type { CompletionStreamEvent } from "@browser-distill/shared"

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
        candidate.selectable = length > 0 && length <= 100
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
        })
        return true
      }
      if (event.type === "fork") {
        if (candidates.has(event.candidateId)) return false
        const parent = candidates.get(event.parentCandidateId)
        if (!parent?.retained) return false
        const prefix = Array.from(parent.text).slice(0, event.forkOffset).join("")
        if (Array.from(prefix).length !== event.forkOffset) return false
        candidates.set(event.candidateId, {
          id: event.candidateId,
          text: prefix,
          terminal: false,
          selectable: false,
          sourceRank: nextRank++,
          nextSequence: 1,
          pending: new Map(),
          retained: true,
        })
        return true
      }
      if (event.type === "append" || event.type === "terminal") {
        const candidate = candidates.get(event.candidateId)
        if (!candidate?.retained || candidate.terminal || event.sequence < candidate.nextSequence)
          return false
        if (event.sequence - candidate.nextSequence > reorderLimit) return false
        candidate.pending.set(event.sequence, event.type === "append" ? event.text : null)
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
      for (const candidate of candidates.values()) {
        if (!candidate.retained) continue
        if (!candidate.text.startsWith(text)) candidate.retained = false
        else candidate.text = candidate.text.slice(text.length)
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
