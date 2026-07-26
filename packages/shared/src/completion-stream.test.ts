import { describe, expect, it, vi } from "vitest"
import {
  completionStreamEnvelopeSchema,
  completionStreamRequestSchema,
  preparedKnowledgeSkillSchema,
  createNdjsonDecoder,
  encodeCompletionEvent,
  splitCompletionAppendText,
  streamedCandidateSafetyCapCodePoints,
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

  it("accepts preparation lifecycle events", () => {
    const events: CompletionStreamEnvelope["event"][] = [
      { type: "preparation-status", stage: "document-structure" },
      { type: "preparation-status", stage: "knowledge-match" },
      { type: "preparation-status", stage: "completion-generation" },
      { type: "preparation-error", stage: "knowledge-match", message: "term model failed", retryable: true },
    ]
    events.forEach(event => expect(completionStreamEnvelopeSchema.parse(scoped(event)).event).toEqual(event))
  })

  it("requires structural document context and preserves complete Skill file maps", () => {
    const request = {
      pageUrl: "https://example.com/doc", pageTitle: "Doc", before: "a", after: "b", blocks: [],
      committedText: "", anchorFingerprint: "anchor", revision: 1,
      sessionId: "session", requestFamilyId: "family", diagnosticRequestId: "trace-1", pageContextVersion: 1, trieRevision: 0,
      documentContext: {
        treeId: "tree", treeVersion: 2, activeNodeId: "n-2",
        initialDisclosure: { treeId: "tree", version: 2, nodes: [] },
        caretDisclosure: { treeId: "tree", version: 2, activeNodeId: "n-2", ancestors: [], active: { id: "n-2", childIds: [], domPath: [0], tag: "p", attributes: {}, directText: "hello", stats: { childCount: 0, textChars: 5 } }, precedingSiblings: [], followingSiblings: [], children: [], caret: { before: "hel", after: "lo" } },
        semanticSignature: { regionKey: "n-2", digest: "digest", tokens: ["hello"] }, recentEdits: [],
      },
    }
    expect(completionStreamRequestSchema.parse(request)).toMatchObject({ diagnosticRequestId: "trace-1", documentContext: { treeId: "tree" } })
    expect(() => completionStreamRequestSchema.parse({ ...request, documentContext: undefined, fastContext: {} })).toThrow()
    expect(preparedKnowledgeSkillSchema.parse({
      skillId: "s", versionId: "v", name: "Skill", summary: "Summary",
      files: { "SKILL.md": "root", "references/long.md": "x".repeat(50_000) },
    }).files["references/long.md"]).toHaveLength(50_000)
  })

  it("chunks astral append text without splitting code points and encodes every envelope", () => {
    const text = `a${"\u{1F600}".repeat(501)}`
    const chunks = splitCompletionAppendText(text)

    expect(chunks.join("")).toBe(text)
    expect(chunks.map(chunk => chunk.length)).toEqual([999, 4])
    expect(chunks.map(chunk => Array.from(chunk).length)).toEqual([500, 2])
    expect(
      chunks.map((chunk, index) =>
        encodeCompletionEvent(
          scoped({ type: "append", candidateId: "astral", sequence: index + 1, text: chunk }),
        ),
      ),
    ).toHaveLength(2)
  })

  it("chunks a safety-cap-sized astral candidate into schema-valid append events", () => {
    const text = "\u{1F600}".repeat(streamedCandidateSafetyCapCodePoints)
    const chunks = splitCompletionAppendText(text)

    expect(chunks).toHaveLength(2)
    expect(chunks.join("")).toBe(text)
    chunks.forEach((chunk, index) => {
      expect(() =>
        completionStreamEnvelopeSchema.parse(
          scoped({ type: "append", candidateId: "cap", sequence: index + 1, text: chunk }),
        ),
      ).not.toThrow()
    })
  })
})
