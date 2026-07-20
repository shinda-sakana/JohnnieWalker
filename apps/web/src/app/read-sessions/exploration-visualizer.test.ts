import { describe, expect, it } from "vitest"
import { domNodeLabel, nextReplayStep } from "./exploration-visualizer"

describe("exploration visualizer progress", () => {
  it("starts a different session at its final step", () => {
    expect(nextReplayStep(2, 4, 7, true)).toBe(7)
  })

  it("follows new live events only while the user is at the previous end", () => {
    expect(nextReplayStep(4, 4, 6, false)).toBe(6)
    expect(nextReplayStep(2, 4, 6, false)).toBe(2)
  })

  it("clamps a historical step when the event set shrinks", () => {
    expect(nextReplayStep(5, 8, 3, false)).toBe(3)
  })

  it("renders snapshot nodes as DOM element syntax", () => {
    expect(
      domNodeLabel({
        id: "main",
        tag: "main",
        role: "article",
        label: "Knowledge",
        summary: "Text",
        childCount: 1,
      }),
    ).toBe('<main role="article" aria-label="Knowledge">')
    expect(domNodeLabel({ id: "p", tag: "p", summary: "Text", childCount: 0 })).toBe("<p>")
  })
})
