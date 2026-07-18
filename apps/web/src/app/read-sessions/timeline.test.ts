import { describe, expect, it } from "vitest"
import { buildTimeline, filterTimeline } from "./timeline"

describe("distill session timeline", () => {
  const messages = [
    {
      id: 1,
      stepIndex: -1,
      role: "user",
      kind: "prompt",
      content: { text: "Explore" },
      createdAt: 10,
    },
    {
      id: 2,
      stepIndex: 0,
      role: "assistant",
      kind: "tool-call",
      content: { input: { nodeId: "n1" } },
      toolName: "read_content",
      toolCallId: "c1",
      createdAt: 20,
    },
    {
      id: 3,
      stepIndex: 0,
      role: "tool",
      kind: "tool-result",
      content: { output: { content: "Evidence" } },
      toolName: "read_content",
      toolCallId: "c1",
      createdAt: 30,
    },
  ]
  const events = [
    {
      id: 8,
      type: "read_content",
      input: { nodeId: "n1" },
      outputSummary: "Evidence",
      nodeIds: ["n1"],
      characters: 8,
      createdAt: 25,
    },
  ]

  it("merges model conversation and document audit chronologically with visual categories", () => {
    expect(
      buildTimeline(messages as any, events).map(item => [item.source, item.category]),
    ).toEqual([
      ["message", "model"],
      ["message", "access"],
      ["event", "document"],
      ["message", "document"],
    ])
  })

  it("filters entries and falls back to historical document events", () => {
    const historical = buildTimeline([], events)
    expect(historical).toHaveLength(1)
    expect(filterTimeline(historical, "document")).toHaveLength(1)
    expect(filterTimeline(historical, "model")).toHaveLength(0)
    expect(filterTimeline(buildTimeline(messages as any, []), "access")).toHaveLength(1)
  })
})
