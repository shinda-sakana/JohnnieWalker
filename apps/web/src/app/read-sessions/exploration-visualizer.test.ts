import { describe, expect, it } from "vitest"
import { nextReplayStep } from "./exploration-visualizer"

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
})
