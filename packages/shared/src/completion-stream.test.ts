import { describe, expect, it, vi } from "vitest"
import {
  completionStreamEnvelopeSchema,
  createNdjsonDecoder,
  encodeCompletionEvent,
  type CompletionStreamEnvelope,
} from "./completion-stream"

const scoped = (event: CompletionStreamEnvelope["event"]): CompletionStreamEnvelope => ({
  sessionId: "session-1",
  requestFamilyId: "family-1",
  anchorFingerprint: "anchor-1",
  pageContextVersion: 3,
  trieRevision: 2,
  phase: "fast-seed",
  event,
})

describe("completion stream protocol", () => {
  it("decodes Unicode envelopes split at arbitrary byte boundaries", () => {
    const envelopes = [
      scoped({ type: "candidate-start", candidateId: "c1", baseRevision: 2 }),
      scoped({ type: "append", candidateId: "c1", sequence: 1, text: "评审结论😀" }),
      scoped({ type: "terminal", candidateId: "c1", sequence: 2 }),
    ]
    const bytes = new TextEncoder().encode(envelopes.map(encodeCompletionEvent).join(""))
    const received: CompletionStreamEnvelope[] = []
    const decoder = createNdjsonDecoder(envelope => received.push(envelope))

    for (const byte of bytes) decoder.push(Uint8Array.of(byte))
    decoder.finish()

    expect(received).toEqual(envelopes)
  })

  it("rejects malformed, incomplete, and invalid events", () => {
    expect(() => completionStreamEnvelopeSchema.parse(scoped({
      type: "append",
      candidateId: "c1",
      sequence: -1,
      text: "invalid",
    }))).toThrow()

    const malformed = createNdjsonDecoder(vi.fn())
    expect(() => malformed.push(new TextEncoder().encode("{bad}\n"))).toThrow()

    const incomplete = createNdjsonDecoder(vi.fn())
    incomplete.push(new TextEncoder().encode('{"sessionId":"unfinished"'))
    expect(() => incomplete.finish()).toThrow("incomplete")
  })

  it("accepts fork, phase, candidate, and request failure events", () => {
    const events: CompletionStreamEnvelope["event"][] = [
      { type: "fork", candidateId: "c2", parentCandidateId: "c1", forkOffset: 13 },
      { type: "candidate-error", candidateId: "c2", message: "invalid fork" },
      { type: "phase-complete", terminalCount: 1 },
      { type: "request-error", message: "provider unavailable" },
    ]

    expect(events.map(event => completionStreamEnvelopeSchema.parse(scoped(event)).event)).toEqual(events)
  })
})
