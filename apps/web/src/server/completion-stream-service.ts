import {
  buildFastSeedPrompt,
  completionStreamRequestSchema,
  type CompletionStreamEnvelope,
  type CompletionStreamRequest,
} from "@browser-distill/shared"
import { normalizeSeedStream } from "./completion-stream"

export function createCompletionStreamService(deps: {
  model: { streamSeed(prompt: string, signal?: AbortSignal): AsyncIterable<string> }
}) {
  return {
    async *open(
      raw: CompletionStreamRequest,
      signal?: AbortSignal,
    ): AsyncGenerator<CompletionStreamEnvelope> {
      const input = completionStreamRequestSchema.parse(raw)
      const scope = {
        sessionId: input.sessionId,
        requestFamilyId: input.requestFamilyId,
        anchorFingerprint: input.anchorFingerprint,
        pageContextVersion: input.pageContextVersion,
        trieRevision: input.trieRevision,
        phase: "fast-seed" as const,
      }
      let terminalCount = 0
      try {
        const prompt = buildFastSeedPrompt(input.fastContext, input.committedText)
        const chunks = deps.model.streamSeed(prompt, signal)
        for await (const event of normalizeSeedStream(chunks, "seed", input.trieRevision)) {
          if (event.type === "terminal") terminalCount++
          yield { ...scope, event }
        }
        yield { ...scope, event: { type: "phase-complete", terminalCount } }
      } catch (error) {
        if (signal?.aborted) throw error
        yield {
          ...scope,
          event: {
            type: "request-error",
            message: error instanceof Error ? error.message : String(error),
          },
        }
      }
    },
  }
}
