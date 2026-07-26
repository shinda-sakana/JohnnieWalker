import { beforeEach, describe, expect, it, vi } from "vitest"

const {
  agentGenerate,
  agentSettings,
  agentStream,
  embedMany,
  embeddingModel,
  generateText,
  streamText,
  jsonOutput,
} = vi.hoisted(() => ({
  agentGenerate: vi.fn(),
  agentSettings: { current: undefined as any },
  agentStream: vi.fn(),
  embedMany: vi.fn(),
  embeddingModel: {},
  generateText: vi.fn(),
  streamText: vi.fn(),
  jsonOutput: { type: "json" },
}))

vi.mock("ai", () => ({
  embedMany,
  generateText,
  streamText,
  isStepCount: (count: number) => ({ kind: "step-count", count }),
  Output: { json: () => jsonOutput },
  tool: (definition: unknown) => definition,
  ToolLoopAgent: class {
    constructor(settings: unknown) {
      agentSettings.current = settings
    }
    generate(input: unknown) {
      return agentGenerate(input)
    }
    stream(input: unknown) {
      return agentStream(input)
    }
  },
}))

vi.mock("@ai-sdk/openai", () => ({
  createOpenAI: () => ({ chat: () => ({}), embeddingModel: () => embeddingModel }),
}))

import { createDeepSeekFetch, createDeepSeekGateway } from "./model"

describe("DeepSeek model gateway", () => {
  beforeEach(() => {
    agentGenerate.mockReset()
    agentStream.mockReset()
    agentSettings.current = undefined
    generateText.mockReset()
    streamText.mockReset()
    embedMany.mockReset()
  })

  it("disables DeepSeek thinking mode for latency-sensitive chat requests", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response("ok"))
    const compatibleFetch = createDeepSeekFetch(fetcher as typeof fetch)

    await compatibleFetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "deepseek-v4-flash", messages: [] }),
    })

    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({
      thinking: { type: "disabled" },
    })
  })

  it("embeds batches through the configured compatible provider", async () => {
    embedMany.mockResolvedValue({
      embeddings: [
        [1, 0],
        [0, 1],
      ],
    })

    await expect(
      createDeepSeekGateway("test-key", "embedding-test").embedMany(["one", "two"]),
    ).resolves.toEqual([
      [1, 0],
      [0, 1],
    ])
    expect(embedMany).toHaveBeenCalledWith({ model: embeddingModel, values: ["one", "two"] })
  })

  it("generates normalized retrieval terms without an embedding model", async () => {
    generateText.mockResolvedValue({
      output: { terms: [" React Fiber ", "updateQueue", "React Fiber", ""] },
    })

    await expect(createDeepSeekGateway("test-key").retrievalTerms("Skill text")).resolves.toEqual([
      "React Fiber",
      "updateQueue",
    ])
    expect(generateText).toHaveBeenCalledWith(expect.objectContaining({ output: jsonOutput }))
  })

  it("generates bounded completion grep terms without tools", async () => {
    generateText.mockResolvedValue({ output: { terms: [" Project rollout ", "风险", "Project rollout", ""] } })
    const abort = new AbortController()
    await expect(createDeepSeekGateway("test-key").completionTerms!("structural prompt", abort.signal))
      .resolves.toEqual(["Project rollout", "风险"])
    expect(generateText).toHaveBeenCalledWith(expect.objectContaining({
      prompt: "structural prompt", abortSignal: abort.signal, output: jsonOutput,
    }))
    expect(generateText.mock.calls.at(-1)![0]).not.toHaveProperty("tools")
  })

  it("treats empty completion grep terms as no knowledge matches", async () => {
    generateText.mockResolvedValue({ output: { terms: ["", "   "] } })
    await expect(createDeepSeekGateway("test-key").completionTerms!("structural prompt"))
      .resolves.toEqual([])
  })

  it("generates a validated document completion batch", async () => {
    const candidates = ["甲", "乙", "丙", "丁", "戊"].map(
      suffix =>
        `团队应先确认关键假设和验收边界，再安排覆盖主要路径的回归测试，同时记录风险、负责人和明确的完成时间。${suffix}`,
    )
    agentGenerate.mockResolvedValue({ text: JSON.stringify({ candidates }) })
    const toolbox = {
      listKnowledgeSkills: vi.fn(() => []),
      readKnowledgeSkillFile: vi.fn(() => ({ ok: false as const, error: "not found" })),
    }

    await expect(createDeepSeekGateway("test-key").complete!("Continue", toolbox)).resolves.toEqual(
      { candidates },
    )
    expect(agentSettings.current.toolChoice).toBe("auto")
    expect(agentSettings.current.stopWhen).toEqual({ kind: "step-count", count: 4 })
    expect(agentSettings.current).not.toHaveProperty("output")
    expect(agentSettings.current.instructions).toContain('{"candidates":["..."]}')
    expect(Object.keys(agentSettings.current.tools)).toEqual([
      "listKnowledgeSkills",
      "readKnowledgeSkillFile",
    ])
    await agentSettings.current.tools.listKnowledgeSkills.execute({})
    await agentSettings.current.tools.readKnowledgeSkillFile.execute({
      skillId: "skill-1",
      path: "SKILL.md",
    })
    expect(toolbox.listKnowledgeSkills).toHaveBeenCalledOnce()
    expect(toolbox.readKnowledgeSkillFile).toHaveBeenCalledWith({
      skillId: "skill-1",
      path: "SKILL.md",
    })
    expect(agentGenerate).toHaveBeenCalledWith({ prompt: "Continue" })
  })

  it("streams a tool-free seed with the configured model and abort signal", async () => {
    async function* output() {
      yield "first"
      yield " second"
    }
    streamText.mockReturnValue({ textStream: output() })
    const abort = new AbortController()

    const received: string[] = []
    for await (const chunk of createDeepSeekGateway("test-key").streamSeed!(
      "seed prompt",
      abort.signal,
    ))
      received.push(chunk)

    expect(received).toEqual(["first", " second"])
    expect(streamText).toHaveBeenCalledWith(
      expect.objectContaining({
        prompt: "seed prompt",
        abortSignal: abort.signal,
        maxOutputTokens: expect.any(Number),
      }),
    )
    expect(streamText.mock.calls[0][0]).not.toHaveProperty("tools")
  })

  it("streams every completion candidate directly without tools", async () => {
    async function* output() {
      yield '{"text":"first branch"}\n'
      yield '{"text":"second branch"}\n'
    }
    streamText.mockReturnValue({ textStream: output() })
    const abort = new AbortController()

    const received: string[] = []
    for await (const chunk of createDeepSeekGateway("test-key").streamCandidate!(
      "branch prompt",
      abort.signal,
    ))
      received.push(chunk)

    expect(received).toEqual(['{"text":"first branch"}\n', '{"text":"second branch"}\n'])

    expect(streamText).toHaveBeenCalledWith(expect.objectContaining({
      prompt: "branch prompt",
      abortSignal: abort.signal,
      maxRetries: 0,
    }))
    expect(streamText.mock.calls.at(-1)![0]).not.toHaveProperty("tools")
    expect(streamText.mock.calls.at(-1)![0]).not.toHaveProperty("toolChoice")
  })

  it("gives reconciliation the exact supported operation shapes", async () => {
    generateText.mockResolvedValue({
      output: { decisions: [{ operation: "unchanged", reason: "already covered" }] },
    })
    await createDeepSeekGateway("test-key").reconcile!("Reconcile")
    const prompt = generateText.mock.calls[0][0].prompt
    expect(prompt).toContain('"operation":"create"')
    expect(prompt).toContain('"operation":"unchanged"')
    expect(prompt).toContain("Return at least one decision")
  })

  it("uses the provider's JSON output instead of parsing malformed response text", async () => {
    const output = {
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
      .mockResolvedValueOnce({
        output: {
          skillOperations: [{ operation: "create", changeSummary: "Missing required fields" }],
        },
      })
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
      skillOperations: [
        { slug: "nutrition-guide", changeSummary: "Created Nutrition Guide" },
        { changeSummary: "Updated skill" },
      ],
    })
    expect(generateText).toHaveBeenCalledTimes(2)
  })

  it("uses the editorial review result as the final create or update result", async () => {
    const candidate = {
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

  it("retries legacy unchanged output and never offers unchanged in model instructions", async () => {
    const valid = {
      skillOperations: [
        {
          operation: "create" as const,
          slug: "rag-guidance",
          name: "RAG guidance",
          summary: "Durable retrieval guidance",
          files: { "SKILL.md": "# RAG guidance\n" },
          changeSummary: "Created RAG guidance",
        },
      ],
    }
    generateText
      .mockResolvedValueOnce({
        output: {
          skillOperations: [
            { operation: "unchanged", skillId: "unrelated", changeSummary: "Unrelated source" },
          ],
        },
      })
      .mockResolvedValueOnce({ output: valid })
      .mockResolvedValueOnce({ output: valid })

    await expect(createDeepSeekGateway("test-key").distill("Distill")).resolves.toEqual(valid)
    expect(generateText).toHaveBeenCalledTimes(3)
    expect(generateText.mock.calls[1][0].prompt).toMatch(/previous response was invalid/i)
    for (const call of generateText.mock.calls)
      expect(call[0].prompt).not.toContain('"operation":"unchanged"')
    expect(generateText.mock.calls[0][0].prompt).toMatch(/at least one.*create.*update/i)
  })

  it("falls back to a valid candidate when editorial review remains invalid", async () => {
    const report = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const candidate = {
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
      .mockResolvedValueOnce({
        output: { skillOperations: [{ operation: "create", changeSummary: "Missing fields" }] },
      })
      .mockResolvedValueOnce({
        output: { skillOperations: [{ operation: "create", changeSummary: "Still missing" }] },
      })
    await expect(createDeepSeekGateway("test-key").distill("Distill")).resolves.toEqual(candidate)
    expect(generateText).toHaveBeenCalledTimes(3)
    expect(report).toHaveBeenCalledOnce()
    report.mockRestore()
  })

  it("retries an initial update whose Skill ID is outside the request allowlist", async () => {
    const valid = {
      skillOperations: [
        {
          operation: "update" as const,
          skillId: "238a7768-2af3-4a9f-862f-8f7df9f4098f",
          files: { "SKILL.md": "# Promise behavior\n" },
          changeSummary: "Integrated shared chain behavior",
        },
      ],
    }
    generateText
      .mockResolvedValueOnce({
        output: {
          ...valid,
          skillOperations: [
            { ...valid.skillOperations[0], skillId: "promise-resolve-behavior" },
          ],
        },
      })
      .mockResolvedValueOnce({ output: valid })
      .mockResolvedValueOnce({ output: valid })

    await expect(
      createDeepSeekGateway("test-key").distill("Distill", {
        allowedSkillIds: [valid.skillOperations[0].skillId],
        domain: "kimi.com",
      }),
    ).resolves.toEqual(valid)
    expect(generateText).toHaveBeenCalledTimes(3)
    expect(generateText.mock.calls[1][0].prompt).toContain("promise-resolve-behavior")
    expect(generateText.mock.calls[1][0].prompt).toContain(valid.skillOperations[0].skillId)
  })

  it("retries invalid editorial targets and falls back to the valid candidate", async () => {
    const report = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const candidate = {
      skillOperations: [
        {
          operation: "update" as const,
          skillId: "allowed-id",
          files: { "SKILL.md": "# Valid candidate\n" },
          changeSummary: "Integrated source limits",
        },
      ],
    }
    const invalidReview = {
      ...candidate,
      skillOperations: [{ ...candidate.skillOperations[0], skillId: "invented-id" }],
    }
    generateText
      .mockResolvedValueOnce({ output: candidate })
      .mockResolvedValueOnce({ output: invalidReview })
      .mockResolvedValueOnce({ output: invalidReview })

    await expect(
      createDeepSeekGateway("test-key").distill("Distill", {
        allowedSkillIds: ["allowed-id"],
        domain: "example.com",
      }),
    ).resolves.toEqual(candidate)
    expect(generateText).toHaveBeenCalledTimes(3)
    expect(generateText.mock.calls[2][0].prompt).toContain("invented-id")
    expect(generateText.mock.calls[2][0].prompt).toContain("allowed-id")
    expect(report).toHaveBeenCalledOnce()
    report.mockRestore()
  })
})
