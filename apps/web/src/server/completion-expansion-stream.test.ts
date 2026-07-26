import { describe, expect, it } from "vitest"
import { parseExpansionJsonl } from "./completion-expansion-stream"

async function* chunks(values: string[]) {
  for (const value of values) yield value
}

describe("completion expansion JSONL parser", () => {
  it("emits decoded previews before terminal output across arbitrary chunks", async () => {
    const events = []
    for await (const event of parseExpansionJsonl(chunks(['{"te', 'xt":"Hel', 'lo"}\n']))) {
      events.push(event)
    }

    expect(events).toEqual([
      { type: "preview", candidateIndex: 0, text: "Hel" },
      { type: "terminal", candidateIndex: 0, text: "Hello" },
    ])
  })

  it("decodes complete Unicode escapes without exposing incomplete escape sequences", async () => {
    const events = []
    for await (const event of parseExpansionJsonl(chunks(['{"text":"你', '好 \\uD83', 'D\\uDE03', '!"}\n']))) {
      events.push(event)
    }

    expect(events).toEqual([
      { type: "preview", candidateIndex: 0, text: "你" },
      { type: "preview", candidateIndex: 0, text: "你好 " },
      { type: "preview", candidateIndex: 0, text: "你好 😃" },
      { type: "terminal", candidateIndex: 0, text: "你好 😃!" },
    ])
  })

  it("isolates malformed and empty lines before parsing the following candidate", async () => {
    const events = []
    for await (const event of parseExpansionJsonl(chunks(['{"text":}\n{"text":""}\r\n{"text":"usable"}\n']))) {
      events.push(event)
    }

    expect(events).toEqual([
      { type: "candidate-error", candidateIndex: 0, message: "Malformed or empty expansion line" },
      { type: "candidate-error", candidateIndex: 1, message: "Malformed or empty expansion line" },
      { type: "terminal", candidateIndex: 2, text: "usable" },
    ])
  })

  it("suppresses duplicate previews while an escape sequence remains incomplete", async () => {
    const events = []
    for await (const event of parseExpansionJsonl(chunks(['{"text":"go', '\\u', '006f', 'd', '"}\n']))) {
      events.push(event)
    }

    expect(events).toEqual([
      { type: "preview", candidateIndex: 0, text: "go" },
      { type: "preview", candidateIndex: 0, text: "goo" },
      { type: "preview", candidateIndex: 0, text: "good" },
      { type: "terminal", candidateIndex: 0, text: "good" },
    ])
  })

  it("reports an interrupted final line after retaining its last preview", async () => {
    const events = []
    for await (const event of parseExpansionJsonl(chunks(['{"text":"interrupted']))) {
      events.push(event)
    }

    expect(events).toEqual([
      { type: "preview", candidateIndex: 0, text: "interrupted" },
      { type: "candidate-error", candidateIndex: 0, message: "Incomplete expansion line" },
    ])
  })

  it("rejects an oversized line and resumes at the next newline", async () => {
    const events = []
    for await (const event of parseExpansionJsonl(chunks(["a".repeat(64 * 1024 + 1), '\n{"text":"next"}\n']))) {
      events.push(event)
    }

    expect(events).toEqual([
      { type: "candidate-error", candidateIndex: 0, message: "Expansion line exceeds 64 KiB" },
      { type: "terminal", candidateIndex: 1, text: "next" },
    ])
  })

  it("parses literal astral Unicode split between its surrogate halves", async () => {
    const emoji = "😃"
    const events = []
    for await (const event of parseExpansionJsonl(chunks([`{"text":"split ${emoji.slice(0, 1)}`, `${emoji.slice(1)} safely"}\n`]))) {
      events.push(event)
    }

    expect(events).toEqual([
      { type: "preview", candidateIndex: 0, text: "split " },
      { type: "terminal", candidateIndex: 0, text: "split 😃 safely" },
    ])
  })

  it("accepts an exact 64 KiB line when an astral character is split across chunks", async () => {
    const emoji = "😃"
    const text = `${"a".repeat(65_521)}${emoji}`
    expect(new TextEncoder().encode(`{"text":"${text}"}`).byteLength).toBe(64 * 1024)
    const events = []
    for await (const event of parseExpansionJsonl(chunks([
      `{"text":"${"a".repeat(65_521)}${emoji.slice(0, 1)}`,
      `${emoji.slice(1)}"}\n`,
    ]))) {
      events.push(event)
    }

    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({ type: "preview", candidateIndex: 0 })
    expect(events[1]).toEqual({ type: "terminal", candidateIndex: 0, text })
  })
})
