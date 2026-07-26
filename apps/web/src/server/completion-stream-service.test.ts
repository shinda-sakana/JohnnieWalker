import { describe, expect, it, vi } from "vitest"
import { createCompletionStreamService } from "./completion-stream-service"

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
    const text = "团队将依据评审结论推进核心功能开发，同时完成关键风险验证、接口联调与回归测试，并在本周内提交可供验收的稳定版本。"
    const model = { streamSeed: vi.fn(async function* () { yield text }) }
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
    const model = { streamSeed: vi.fn(() => { throw new Error("provider unavailable") }) }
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
      streamSeed: vi.fn(async function* () { yield initial }),
    }
    const service = createCompletionStreamService({ model })
    const events = []

    for await (const envelope of service.open(input)) events.push(envelope)

    expect(model.streamSeed).toHaveBeenCalledTimes(1)
    expect(events.filter(envelope => envelope.event.type === "candidate-error")).toHaveLength(0)
    expect(events.some(envelope => envelope.event.type === "terminal")).toBe(true)
    expect(events.at(-1)?.event).toEqual({ type: "phase-complete", terminalCount: 1 })
  })

  it("starts tool-enabled branch expansion after the seed terminal", async () => {
    const seed = "团队将依据评审结论推进核心功能开发，同时完成关键风险验证、接口联调与回归测试，并在本周内提交可供验收的稳定版本。"
    const expanded = ["甲", "乙", "丙", "丁"].map(mark => `${seed.slice(0, 18)}${mark}${"后续执行计划将明确负责人和完成时间并同步风险变化。".repeat(2)}`.slice(0, 70))
    const model = {
      streamSeed: vi.fn(async function* () { yield seed }),
      expand: vi.fn(async () => expanded),
    }
    const service = createCompletionStreamService({ model })
    const events = []
    for await (const envelope of service.open(input)) events.push(envelope)

    expect(model.expand).toHaveBeenCalledWith(
      expect.objectContaining({ seed }),
      expect.anything(),
      undefined,
    )
    expect(events.some(envelope => envelope.phase === "branch-expand" && envelope.event.type === "fork")).toBe(true)
    expect(events.at(-1)).toMatchObject({ phase: "branch-expand", event: { type: "phase-complete" } })
  })

  it("keeps short branch expansions as valid candidates", async () => {
    const seed = "A concise seed"
    const model = {
      streamSeed: vi.fn(async function* () { yield seed }),
      expand: vi.fn(async () => ["A short alternative"]),
    }
    const service = createCompletionStreamService({ model })
    const events = []

    for await (const envelope of service.open(input)) events.push(envelope)

    expect(events.some(envelope => envelope.phase === "branch-expand" && envelope.event.type === "fork")).toBe(true)
    expect(events.at(-1)).toMatchObject({ phase: "branch-expand", event: { type: "phase-complete", terminalCount: 2 } })
  })
})
