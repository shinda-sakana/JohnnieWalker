import { describe, expect, it } from "vitest"
import { normalizeSeedStream } from "./completion-stream"

async function* chunks(values: string[]) {
  for (const value of values) yield value
}

describe("completion seed stream normalizer", () => {
  it("emits contiguous Unicode append events and a valid terminal", async () => {
    const text = "团队将依据评审结论推进核心功能开发，同时完成关键风险验证、接口联调与回归测试，并在本周内提交可供验收的稳定版本。"
    const events = []
    for await (const event of normalizeSeedStream(chunks([text.slice(0, 17), text.slice(17)]), "c1", 4))
      events.push(event)

    expect(events[0]).toEqual({ type: "candidate-start", candidateId: "c1", baseRevision: 4 })
    expect(events.filter(event => event.type === "append").map(event => event.sequence)).toEqual([1, 2])
    expect(events.at(-1)).toEqual({ type: "terminal", candidateId: "c1", sequence: 3 })
  })

  it("accepts short output while isolating control-character output", async () => {
    const short = []
    for await (const event of normalizeSeedStream(chunks(["too short"]), "short", 1)) short.push(event)
    expect(short.at(-1)).toEqual({ type: "terminal", candidateId: "short", sequence: 2 })

    const invalid = []
    for await (const event of normalizeSeedStream(chunks(["a".repeat(50) + "\u0001"]), "bad", 1)) invalid.push(event)
    expect(invalid.at(-1)).toMatchObject({ type: "candidate-error", candidateId: "bad" })
  })

  it("rejects an empty provider response", async () => {
    const events = []
    for await (const event of normalizeSeedStream(chunks([]), "empty", 1)) events.push(event)
    expect(events.at(-1)).toMatchObject({ type: "candidate-error", candidateId: "empty" })
  })

  it("accepts seed output above the one-hundred-point guidance", async () => {
    const events = []
    const seed = "\u{1F600}".repeat(501)
    for await (const event of normalizeSeedStream(chunks([seed]), "emoji", 1)) events.push(event)
    const text = events
      .filter(event => event.type === "append")
      .map(event => "text" in event ? event.text : "")
      .join("")

    expect(text).toBe(seed)
    expect(events.filter(event => event.type === "append").map(event => event.sequence)).toEqual([
      1,
      2,
    ])
    expect(events.at(-1)?.type).toBe("terminal")
  })

  it("rejects seed output above the pathological safety cap", async () => {
    const events = []
    for await (const event of normalizeSeedStream(
      chunks(["\u{1F600}".repeat(1_001)]),
      "overflow",
      1,
    ))
      events.push(event)

    expect(events.at(-1)).toMatchObject({
      type: "candidate-error",
      candidateId: "overflow",
    })
    expect(events.some(event => event.type === "terminal")).toBe(false)
  })
})
