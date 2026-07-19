import { beforeEach, describe, expect, it, vi } from "vitest"

const { generateText, jsonOutput } = vi.hoisted(() => ({
  generateText: vi.fn(),
  jsonOutput: { type: "json" },
}))

vi.mock("ai", () => ({
  generateText,
  Output: { json: () => jsonOutput },
}))

vi.mock("@ai-sdk/openai", () => ({
  createOpenAI: () => ({ chat: () => ({}) }),
}))

import { createDeepSeekGateway } from "./model"

describe("DeepSeek model gateway", () => {
  beforeEach(() => generateText.mockReset())

  it("uses the provider's JSON output instead of parsing malformed response text", async () => {
    const output = {
      cards: [{ title: "Card", summary: "Summary", keyPoints: ["Point"], tags: [] }],
      skillOperations: [
        {
          operation: "create",
          slug: "json-output",
          name: "JSON output",
          summary: "Structured response",
          files: { "SKILL.md": '# JSON output\n\nA "quoted" value.' },
          changeSummary: "Created",
        },
      ],
    }
    generateText.mockResolvedValue({
      output,
      text: '{\n  "files": { "SKILL.md": "# Broken\nA "quoted" value" }\n}',
    })

    await expect(createDeepSeekGateway("test-key").distill("Distill this page")).resolves.toEqual(
      output,
    )
    expect(generateText).toHaveBeenCalledWith(expect.objectContaining({ output: jsonOutput }))
  })

  it("retries once when the model returns JSON that violates the result schema", async () => {
    const validOutput = {
      cards: [{ title: "Card", summary: "Summary", keyPoints: ["Point"], tags: [] }],
      skillOperations: [
        {
          operation: "create",
          slug: "retry-output",
          name: "Retry output",
          summary: "Valid second response",
          files: { "SKILL.md": "# Retry output\n" },
          changeSummary: "Created",
        },
      ],
    }
    generateText
      .mockResolvedValueOnce({ output: { cards: validOutput.cards, skillOperations: [] } })
      .mockResolvedValueOnce({ output: validOutput })
      .mockResolvedValueOnce({ output: validOutput })

    await expect(createDeepSeekGateway("test-key").distill("Distill this page")).resolves.toEqual(
      validOutput,
    )
    expect(generateText).toHaveBeenCalledTimes(3)
    expect(generateText.mock.calls[1][0].prompt).toMatch(/previous response was invalid/i)
  })

  it("accepts an update identified by skillId when the model omits the existing slug", async () => {
    const output = {
      cards: [{ title: "Card", summary: "Summary", keyPoints: ["Point"], tags: [] }],
      skillOperations: [
        {
          operation: "update",
          skillId: "existing-skill-id",
          files: { "SKILL.md": "# Updated\n" },
          changeSummary: "Updated existing skill",
        },
      ],
    }
    generateText.mockResolvedValue({ output })
    await expect(createDeepSeekGateway("test-key").distill("Distill")).resolves.toEqual(output)
    expect(generateText).toHaveBeenCalledTimes(2)
  })

  it("repairs omitted generated metadata before validating a skill-only response", async () => {
    generateText.mockResolvedValue({
      output: {
        cards: [],
        skillOperations: [
          {
            operation: "create",
            name: "Nutrition Guide",
            summary: "Practical nutrition knowledge",
            files: { "SKILL.md": "# Nutrition Guide\n" },
          },
          {
            operation: "update",
            skillId: "existing-skill-id",
            files: { "SKILL.md": "# Updated\n" },
          },
        ],
      },
    })

    await expect(createDeepSeekGateway("test-key").distill("Distill")).resolves.toMatchObject({
      cards: [],
      skillOperations: [
        { slug: "nutrition-guide", changeSummary: "Created Nutrition Guide" },
        { changeSummary: "Updated skill" },
      ],
    })
    expect(generateText).toHaveBeenCalledTimes(2)
  })

  it("uses the editorial review result as the final create or update result", async () => {
    const candidate = {
      cards: [],
      skillOperations: [
        {
          operation: "create" as const,
          slug: "candidate",
          name: "Candidate",
          summary: "Candidate summary",
          files: { "SKILL.md": "# Candidate\n" },
          changeSummary: "Added initial topic",
        },
      ],
    }
    const reviewed = {
      ...candidate,
      skillOperations: [
        {
          ...candidate.skillOperations[0],
          files: {
            "SKILL.md": "# Candidate\n\n```distill:ref\nreferences/details.md\n```\n",
            "references/details.md": "# Details\n\nDense evidence.",
          },
          changeSummary: "Added topic details and separated supporting evidence",
        },
      ],
    }
    generateText
      .mockResolvedValueOnce({ output: candidate })
      .mockResolvedValueOnce({ output: reviewed })
    await expect(createDeepSeekGateway("test-key").distill("ORIGINAL INPUT")).resolves.toEqual(
      reviewed,
    )
    expect(generateText.mock.calls[1][0].prompt).toContain("ORIGINAL INPUT")
    expect(generateText.mock.calls[1][0].prompt).toContain("Editorial checklist")
  })

  it("skips editorial review when every skill operation is unchanged", async () => {
    const output = {
      cards: [],
      skillOperations: [{ operation: "unchanged" as const, changeSummary: "No new knowledge" }],
    }
    generateText.mockResolvedValueOnce({ output })
    await expect(createDeepSeekGateway("test-key").distill("Distill")).resolves.toEqual(output)
    expect(generateText).toHaveBeenCalledOnce()
  })

  it("falls back to a valid candidate when editorial review remains invalid", async () => {
    const report = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const candidate = {
      cards: [],
      skillOperations: [
        {
          operation: "update" as const,
          skillId: "existing",
          files: { "SKILL.md": "# Valid candidate\n" },
          changeSummary: "Integrated source limits",
        },
      ],
    }
    generateText
      .mockResolvedValueOnce({ output: candidate })
      .mockResolvedValueOnce({ output: { cards: [], skillOperations: [] } })
      .mockResolvedValueOnce({ output: { cards: [], skillOperations: [] } })
    await expect(createDeepSeekGateway("test-key").distill("Distill")).resolves.toEqual(candidate)
    expect(generateText).toHaveBeenCalledTimes(3)
    expect(report).toHaveBeenCalledOnce()
    report.mockRestore()
  })
})
