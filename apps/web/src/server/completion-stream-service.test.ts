import { describe, expect, it, vi } from "vitest"
import { completionStreamEnvelopeSchema, encodeCompletionEvent } from "@browser-distill/shared"
import { createCompletionStreamService } from "./completion-stream-service"

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(next => {
    resolve = next
  })
  return { promise, resolve }
}

const input = {
  pageUrl: "https://example.com/doc",
  pageTitle: "Release plan",
  before: "Next, ",
  after: "will be scheduled.",
  blocks: ["Implementation is ready"],
  committedText: "",
  anchorFingerprint: "anchor:1",
  revision: 2,
  sessionId: "session-1",
  requestFamilyId: "family-1",
  pageContextVersion: 3,
  trieRevision: 4,
  fastContext: {
    pageTitle: "Release plan",
    sectionPath: ["Delivery"],
    sectionSummary: "Implementation is ready",
    caretBefore: "Next, ",
    caretAfter: "will be scheduled.",
    recentEdits: [],
  },
}

describe("completion stream service", () => {
  it("scopes seed events and completes after the first terminal", async () => {
    const text =
      "团队将依据评审结论推进核心功能开发，同时完成关键风险验证、接口联调与回归测试，并在本周内提交可供验收的稳定版本。"
    const model = {
      streamSeed: vi.fn(async function* () {
        yield text
      }),
    }
    const service = createCompletionStreamService({ model })
    const events = []

    for await (const envelope of service.open(input)) events.push(envelope)

    expect(events[0]).toMatchObject({
      sessionId: "session-1",
      requestFamilyId: "family-1",
      phase: "fast-seed",
      event: { type: "candidate-start" },
    })
    expect(events.some(envelope => envelope.event.type === "terminal")).toBe(true)
    expect(events.at(-1)?.event).toEqual({ type: "phase-complete", terminalCount: 1 })
    expect(model.streamSeed).toHaveBeenCalledWith(expect.stringContaining("exactly one"), undefined)
  })

  it("passes cancellation and converts provider failure to a request event", async () => {
    const model = {
      streamSeed: vi.fn(() => {
        throw new Error("provider unavailable")
      }),
    }
    const service = createCompletionStreamService({ model })
    const abort = new AbortController()
    const events = []
    for await (const envelope of service.open(input, abort.signal)) events.push(envelope)

    expect(events).toHaveLength(1)
    expect(events[0].event).toEqual({ type: "request-error", message: "provider unavailable" })
  })

  it("accepts a naturally short seed without requesting a continuation", async () => {
    const initial = "a".repeat(44)
    const model = {
      streamSeed: vi.fn(async function* () {
        yield initial
      }),
    }
    const service = createCompletionStreamService({ model })
    const events = []

    for await (const envelope of service.open(input)) events.push(envelope)

    expect(model.streamSeed).toHaveBeenCalledTimes(1)
    expect(events.filter(envelope => envelope.event.type === "candidate-error")).toHaveLength(0)
    expect(events.some(envelope => envelope.event.type === "terminal")).toBe(true)
    expect(events.at(-1)?.event).toEqual({ type: "phase-complete", terminalCount: 1 })
  })

  it("reveals preview deltas and terminals before the expansion provider ends", async () => {
    const seed = "甲😀共同起点"
    const allowTerminal = deferred()
    const allowSecondCandidate = deferred()
    let providerEnded = false
    const model = {
      streamSeed: vi.fn(async function* () {
        yield seed
      }),
      streamExpansion: vi.fn(async function* () {
        yield '{"text":"甲😀新分'
        await allowTerminal.promise
        yield '支"}\n'
        await allowSecondCandidate.promise
        yield '{"text":"甲😀另一分支"}\n'
        providerEnded = true
      }),
    }
    const service = createCompletionStreamService({ model })
    const events: any[] = []
    const finished = (async () => {
      for await (const envelope of service.open(input)) events.push(envelope)
    })()

    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({
          phase: "branch-expand",
          event: { type: "append", candidateId: "branch-1", sequence: 1, text: "新分" },
        }),
      ),
    )
    expect(providerEnded).toBe(false)
    expect(events).toContainEqual(
      expect.objectContaining({
        phase: "branch-expand",
        event: { type: "fork", candidateId: "branch-1", parentCandidateId: "seed", forkOffset: 2 },
      }),
    )
    expect(events).not.toContainEqual(
      expect.objectContaining({
        event: expect.objectContaining({ type: "terminal", candidateId: "branch-1" }),
      }),
    )

    allowTerminal.resolve()
    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({
          phase: "branch-expand",
          event: { type: "terminal", candidateId: "branch-1", sequence: 3 },
        }),
      ),
    )
    expect(events).toContainEqual(
      expect.objectContaining({
        phase: "branch-expand",
        event: { type: "append", candidateId: "branch-1", sequence: 2, text: "支" },
      }),
    )
    expect(
      events.some(
        envelope => envelope.event.type === "fork" && envelope.event.candidateId === "branch-2",
      ),
    ).toBe(false)
    expect(providerEnded).toBe(false)

    allowSecondCandidate.resolve()
    await finished

    expect(model.streamExpansion).toHaveBeenCalledWith(
      expect.objectContaining({ seed }),
      expect.anything(),
      undefined,
    )
    expect(events).toContainEqual(
      expect.objectContaining({
        phase: "branch-expand",
        event: { type: "fork", candidateId: "branch-2", parentCandidateId: "seed", forkOffset: 2 },
      }),
    )
    expect(events.at(-1)).toMatchObject({
      phase: "branch-expand",
      event: { type: "phase-complete", terminalCount: 3 },
    })
  })

  it("keeps short branch expansions as valid candidates", async () => {
    const seed = "A concise seed"
    const model = {
      streamSeed: vi.fn(async function* () {
        yield seed
      }),
      streamExpansion: vi.fn(async function* () {
        yield '{"text":"A short alternative"}\n'
      }),
    }
    const service = createCompletionStreamService({ model })
    const events = []

    for await (const envelope of service.open(input)) events.push(envelope)

    expect(
      events.some(envelope => envelope.phase === "branch-expand" && envelope.event.type === "fork"),
    ).toBe(true)
    expect(events.at(-1)).toMatchObject({
      phase: "branch-expand",
      event: { type: "phase-complete", terminalCount: 2 },
    })
  })

  it("isolates an invalid accepted branch without suppressing the next valid branch", async () => {
    const seed = "seed"
    const pathological = `seed ${"x".repeat(996)}`
    const model = {
      streamSeed: vi.fn(async function* () {
        yield seed
      }),
      streamExpansion: vi.fn(async function* () {
        yield [
          '{"text":"seed"}',
          '{"text":"seed distinct"}',
          "not-json",
          '{"text":"seed distinct"}',
          '{"text":""}',
          JSON.stringify({ text: pathological }),
        ].join("\n") + "\n"
      }),
    }
    const service = createCompletionStreamService({ model })
    const events: any[] = []

    for await (const envelope of service.open(input)) events.push(envelope)

    expect(
      events.filter(
        envelope => envelope.phase === "branch-expand" && envelope.event.type === "terminal",
      ),
    ).toEqual([
      expect.objectContaining({ event: expect.objectContaining({ candidateId: "branch-2" }) }),
    ])
    expect(
      events
        .filter(
          envelope =>
            envelope.phase === "branch-expand" && envelope.event.type === "candidate-error",
        )
        .map(envelope => envelope.event.candidateId),
    ).toEqual(["branch-1"])
    expect(events.at(-1)).toMatchObject({
      phase: "branch-expand",
      event: { type: "phase-complete", terminalCount: 2 },
    })
  })

  it("accepts terminal expansion candidates above the 100-point guidance", async () => {
    const candidate = "x".repeat(101)
    const model = {
      streamSeed: vi.fn(async function* () {
        yield "seed"
      }),
      streamExpansion: vi.fn(async function* () {
        yield `${JSON.stringify({ text: candidate })}\n`
      }),
    }
    const service = createCompletionStreamService({ model })
    const events: any[] = []

    for await (const envelope of service.open(input)) events.push(envelope)

    expect(events).toContainEqual(
      expect.objectContaining({
        phase: "branch-expand",
        event: expect.objectContaining({ type: "terminal", candidateId: "branch-1" }),
      }),
    )
    expect(events).not.toContainEqual(
      expect.objectContaining({
        event: expect.objectContaining({ type: "candidate-error", candidateId: "branch-1" }),
      }),
    )
  })

  it("emits a safety-cap-sized astral expansion as schema-valid append chunks", async () => {
    const candidate = "\u{1F600}".repeat(1_000)
    const model = {
      streamSeed: vi.fn(async function* () {
        yield "seed"
      }),
      streamExpansion: vi.fn(async function* () {
        yield `${JSON.stringify({ text: candidate })}\n`
      }),
    }
    const service = createCompletionStreamService({ model })
    const events: any[] = []

    for await (const envelope of service.open(input)) events.push(envelope)

    const appends = events.filter(
      envelope => envelope.phase === "branch-expand" && envelope.event.type === "append",
    )
    expect(appends.map(envelope => envelope.event.sequence)).toEqual([1, 2])
    expect(appends.map(envelope => envelope.event.text.length)).toEqual([1_000, 1_000])
    expect(appends.map(envelope => Array.from(envelope.event.text).length)).toEqual([500, 500])
    appends.forEach(envelope => {
      expect(() => completionStreamEnvelopeSchema.parse(envelope)).not.toThrow()
      expect(() => encodeCompletionEvent(envelope)).not.toThrow()
    })
    expect(events).toContainEqual(
      expect.objectContaining({
        phase: "branch-expand",
        event: { type: "terminal", candidateId: "branch-1", sequence: 3 },
      }),
    )
  })

  it("stops expansion events after cancellation without retracting prior terminals", async () => {
    const allowSecondCandidate = deferred()
    const abort = new AbortController()
    const model = {
      streamSeed: vi.fn(async function* () {
        yield "seed"
      }),
      streamExpansion: vi.fn(async function* () {
        yield '{"text":"seed retained"}\n'
        await allowSecondCandidate.promise
        yield '{"text":"seed late"}\n'
      }),
    }
    const service = createCompletionStreamService({ model })
    const events: any[] = []
    const finished = (async () => {
      for await (const envelope of service.open(input, abort.signal)) events.push(envelope)
    })()

    await vi.waitFor(() =>
      expect(events).toContainEqual(
        expect.objectContaining({
          event: expect.objectContaining({ type: "terminal", candidateId: "branch-1" }),
        }),
      ),
    )
    abort.abort()
    allowSecondCandidate.resolve()
    await finished

    expect(events).toContainEqual(
      expect.objectContaining({
        event: expect.objectContaining({ type: "terminal", candidateId: "branch-1" }),
      }),
    )
    expect(
      events.some(
        envelope => "candidateId" in envelope.event && envelope.event.candidateId === "branch-2",
      ),
    ).toBe(false)
  })

  it("scopes expansion failures without removing the terminal seed", async () => {
    const model = {
      streamSeed: vi.fn(async function* () {
        yield "seed"
      }),
      streamExpansion: vi.fn(async function* () {
        throw new Error("expansion unavailable")
      }),
    }
    const service = createCompletionStreamService({ model })
    const events: any[] = []

    for await (const envelope of service.open(input)) events.push(envelope)

    expect(events).toContainEqual(
      expect.objectContaining({
        phase: "fast-seed",
        event: expect.objectContaining({ type: "terminal", candidateId: "seed" }),
      }),
    )
    expect(events.at(-1)).toMatchObject({
      phase: "branch-expand",
      event: { type: "request-error", message: "expansion unavailable" },
    })
  })

  it("fails incomplete previews before reporting a provider interruption", async () => {
    const model = {
      streamSeed: vi.fn(async function* () {
        yield "seed"
      }),
      streamExpansion: vi.fn(async function* () {
        yield '{"text":"seed retained"}\n{"text":"seed unfinished'
        throw new Error("provider interrupted")
      }),
    }
    const service = createCompletionStreamService({ model })
    const events: any[] = []

    for await (const envelope of service.open(input)) events.push(envelope)

    const branchEvents = events.filter(envelope => envelope.phase === "branch-expand")
    const retainedTerminal = branchEvents.findIndex(
      envelope =>
        envelope.event.type === "terminal" && envelope.event.candidateId === "branch-1",
    )
    const previewFailure = branchEvents.findIndex(
      envelope =>
        envelope.event.type === "candidate-error" && envelope.event.candidateId === "branch-2",
    )
    const requestFailure = branchEvents.findIndex(
      envelope => envelope.event.type === "request-error",
    )

    expect(retainedTerminal).toBeGreaterThanOrEqual(0)
    expect(previewFailure).toBeGreaterThan(retainedTerminal)
    expect(requestFailure).toBeGreaterThan(previewFailure)
    expect(branchEvents).not.toContainEqual(
      expect.objectContaining({
        event: expect.objectContaining({ type: "candidate-error", candidateId: "branch-1" }),
      }),
    )
  })

  it("emits only the first two expansion candidates", async () => {
    const model = {
      streamSeed: vi.fn(async function* () {
        yield "seed"
      }),
      streamExpansion: vi.fn(async function* () {
        yield Array.from({ length: 3 }, (_, index) =>
          JSON.stringify({ text: `candidate ${index + 1}` }),
        ).join("\n") + "\n"
      }),
    }
    const service = createCompletionStreamService({ model })
    const events: any[] = []

    for await (const envelope of service.open(input)) events.push(envelope)

    const terminalIds = events
      .filter(envelope => envelope.phase === "branch-expand" && envelope.event.type === "terminal")
      .map(envelope => envelope.event.candidateId)
    expect(terminalIds).toEqual(["branch-1", "branch-2"])
    expect(
      events.filter(
        envelope =>
          envelope.phase === "branch-expand" &&
          "candidateId" in envelope.event &&
          envelope.event.candidateId === "branch-3",
      ),
    ).toEqual([])
    expect(events.at(-1)).toMatchObject({
      event: { type: "phase-complete", terminalCount: 3 },
    })
  })

  it("completes normally when the provider returns only one expansion candidate", async () => {
    const model = {
      streamSeed: vi.fn(async function* () {
        yield "seed"
      }),
      streamExpansion: vi.fn(async function* () {
        yield '{"text":"only branch"}\n'
      }),
    }
    const service = createCompletionStreamService({ model })
    const events: any[] = []

    for await (const envelope of service.open(input)) events.push(envelope)

    expect(model.streamExpansion).toHaveBeenCalledTimes(1)
    expect(
      events
        .filter(envelope => envelope.phase === "branch-expand" && envelope.event.type === "terminal")
        .map(envelope => envelope.event.candidateId),
    ).toEqual(["branch-1"])
    expect(events.at(-1)).toMatchObject({
      event: { type: "phase-complete", terminalCount: 2 },
    })
  })

  it.each(["fork", "append"] as const)(
    "stops immediately when cancellation follows an expansion %s envelope",
    async boundary => {
      const abort = new AbortController()
      const model = {
        streamSeed: vi.fn(async function* () {
          yield "seed"
        }),
        streamExpansion: vi.fn(async function* () {
          yield '{"text":"seed branch"}\n'
        }),
      }
      const service = createCompletionStreamService({ model })
      const iterator = service.open(input, abort.signal)
      let envelope

      do {
        const next = await iterator.next()
        expect(next.done).toBe(false)
        envelope = next.value
      } while (
        envelope.event.type !== boundary ||
        !("candidateId" in envelope.event) ||
        envelope.event.candidateId !== "branch-1"
      )

      abort.abort()
      const remaining = []
      for await (const later of iterator) remaining.push(later)

      expect(remaining).toEqual([])
    },
  )

  it("does not emit seed phase-complete after cancellation follows the seed terminal", async () => {
    const abort = new AbortController()
    const model = {
      streamSeed: vi.fn(async function* () {
        yield "seed"
      }),
    }
    const service = createCompletionStreamService({ model })
    const iterator = service.open(input, abort.signal)
    let envelope

    do {
      const next = await iterator.next()
      expect(next.done).toBe(false)
      envelope = next.value
    } while (envelope.event.type !== "terminal")

    abort.abort()
    const remaining = []
    for await (const later of iterator) remaining.push(later)

    expect(remaining).toEqual([])
  })
})
