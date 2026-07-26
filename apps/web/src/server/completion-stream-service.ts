import {
  buildPreparedCompletionPrompt,
  completionStreamRequestSchema,
  splitCompletionAppendText,
  streamedCandidateSafetyCapCodePoints,
  type CompletionStreamEnvelope,
  type CompletionStreamRequest,
  type PreparedCompletionContext,
} from "@browser-distill/shared"
import { normalizeSeedStream } from "./completion-stream"
import { mergeAsyncStreams } from "./concurrent-streams"

type CandidateState = {
  text: string
  forked: boolean
  failed: boolean
  sequence: number
}

const commonPrefixLength = (left: string, right: string) => {
  const a = Array.from(left)
  const b = Array.from(right)
  let index = 0
  while (index < a.length && index < b.length && a[index] === b[index]) index++
  return index
}

export function createCompletionStreamService(deps: {
  model: { streamCandidate(prompt: string, signal?: AbortSignal): AsyncIterable<string> }
  context: { prepare(input: CompletionStreamRequest["documentContext"], signal?: AbortSignal): Promise<PreparedCompletionContext> }
}) {
  return {
    async *open(raw: CompletionStreamRequest, signal?: AbortSignal): AsyncGenerator<CompletionStreamEnvelope> {
      const input = completionStreamRequestSchema.parse(raw)
      const baseScope = {
        sessionId: input.sessionId,
        requestFamilyId: input.requestFamilyId,
        anchorFingerprint: input.anchorFingerprint,
        pageContextVersion: input.pageContextVersion,
        trieRevision: input.trieRevision,
      }
      const seedScope = { ...baseScope, phase: "fast-seed" as const }
      yield { ...seedScope, event: { type: "preparation-status", stage: "document-structure" } }
      yield { ...seedScope, event: { type: "preparation-status", stage: "knowledge-match" } }

      let prepared: PreparedCompletionContext
      try {
        prepared = await deps.context.prepare(input.documentContext, signal)
      } catch (error) {
        if (signal?.aborted) return
        yield {
          ...seedScope,
          event: {
            type: "preparation-error",
            stage: "knowledge-match",
            message: error instanceof Error ? error.message : String(error),
            retryable: true,
          },
        }
        return
      }
      if (signal?.aborted) return
      yield { ...seedScope, event: { type: "preparation-status", stage: "completion-generation" } }

      let seed = ""
      let seedTerminal = false
      try {
        const prompt = buildPreparedCompletionPrompt(prepared, input.committedText, "seed")
        for await (const event of normalizeSeedStream(
          deps.model.streamCandidate(prompt, signal),
          "seed",
          input.trieRevision,
        )) {
          if (signal?.aborted) return
          if (event.type === "append") seed += event.text
          if (event.type === "terminal") seedTerminal = true
          yield { ...seedScope, event }
        }
      } catch (error) {
        if (signal?.aborted) return
        yield { ...seedScope, event: { type: "request-error", message: error instanceof Error ? error.message : String(error) } }
        return
      }
      yield { ...seedScope, event: { type: "phase-complete", terminalCount: seedTerminal ? 1 : 0 } }
      if (!seedTerminal || signal?.aborted) return

      const branchScope = { ...baseScope, phase: "branch-expand" as const }
      const sources = (["branch-1", "branch-2"] as const).map(id => ({
        id,
        stream: deps.model.streamCandidate(
          buildPreparedCompletionPrompt(prepared, input.committedText, id, seed),
          signal,
        ),
      }))
      const states = new Map<string, CandidateState>(sources.map(source => [source.id, {
        text: "", forked: false, failed: false, sequence: 0,
      }]))
      let branchTerminals = 0

      for await (const merged of mergeAsyncStreams(sources, signal)) {
        if (signal?.aborted) return
        const state = states.get(merged.streamId)!
        if (state.failed) continue
        if (merged.type === "error") {
          state.failed = true
          yield { ...branchScope, event: { type: "candidate-error", candidateId: merged.streamId, message: merged.value } }
          continue
        }
        if (merged.type === "chunk") {
          state.text += merged.value
          if (Array.from(state.text).length > streamedCandidateSafetyCapCodePoints) {
            state.failed = true
            yield { ...branchScope, event: { type: "candidate-error", candidateId: merged.streamId, message: `Candidate exceeds ${streamedCandidateSafetyCapCodePoints} Unicode code points` } }
            continue
          }
        }

        const prefix = commonPrefixLength(seed, state.text)
        const diverged = prefix < Math.min(Array.from(seed).length, Array.from(state.text).length) || Array.from(state.text).length > Array.from(seed).length
        if (!state.forked && (diverged || merged.type === "done")) {
          if (merged.type === "done" && state.text === seed) {
            state.failed = true
            yield { ...branchScope, event: { type: "candidate-error", candidateId: merged.streamId, message: "Duplicate branch candidate" } }
            continue
          }
          state.forked = true
          yield { ...branchScope, event: { type: "fork", candidateId: merged.streamId, parentCandidateId: "seed", forkOffset: prefix } }
          const suffix = Array.from(state.text).slice(prefix).join("")
          for (const text of splitCompletionAppendText(suffix))
            yield { ...branchScope, event: { type: "append", candidateId: merged.streamId, sequence: ++state.sequence, text } }
        } else if (state.forked && merged.type === "chunk") {
          for (const text of splitCompletionAppendText(merged.value))
            yield { ...branchScope, event: { type: "append", candidateId: merged.streamId, sequence: ++state.sequence, text } }
        }
        if (merged.type === "done" && state.forked) {
          branchTerminals++
          yield { ...branchScope, event: { type: "terminal", candidateId: merged.streamId, sequence: ++state.sequence } }
        }
      }
      if (!signal?.aborted)
        yield { ...branchScope, event: { type: "phase-complete", terminalCount: (seedTerminal ? 1 : 0) + branchTerminals } }
    },
  }
}
