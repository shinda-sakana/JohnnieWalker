import { hasToolCall, isStepCount, streamText, tool, ToolLoopAgent } from "ai"
import { z } from "zod"
import {
  buildWritingGenerationPrompt,
  buildWritingResearchPrompt,
  type CompletionDocumentContext,
  type WritingResearchCall,
} from "@browser-distill/shared"
import { createDeepSeekModel } from "./model"
import {
  createWritingResearchToolbox,
  type LoadedWritingSkill,
  type WritingResearchToolbox,
  type WritingSkillCatalogItem,
} from "./writing-research"

type ResearchAgentTools = Pick<WritingResearchToolbox, "searchSkills" | "readSkill" | "finishResearch">

type RunResearchAgent = (input: {
  prompt: string
  tools: ResearchAgentTools
  signal?: AbortSignal
}) => Promise<void>

type StreamWriting = (prompt: string, signal?: AbortSignal) => AsyncIterable<string>

async function defaultRunResearchAgent(input: Parameters<RunResearchAgent>[0]) {
  const agent = new ToolLoopAgent({
    model: createDeepSeekModel(),
    instructions: "Use the available tools to research the writing request. You must call finishResearch when research is sufficient.",
    tools: {
      searchSkills: tool({
        description: "Grep across every current local Knowledge Skill and return matching metadata and short snippets.",
        inputSchema: z.object({ query: z.string().min(1).max(1_000) }),
        execute: input.tools.searchSkills,
      }),
      readSkill: tool({
        description: "Load every file from one exact current Knowledge Skill for final writing.",
        inputSchema: z.object({ skillId: z.string().min(1) }),
        execute: input.tools.readSkill,
      }),
      finishResearch: tool({
        description: "Finish research when enough relevant evidence has been loaded.",
        inputSchema: z.object({ reason: z.string().min(1).max(2_000) }),
        execute: input.tools.finishResearch,
      }),
    },
    stopWhen: [hasToolCall("finishResearch"), isStepCount(8)],
  })
  await agent.generate({ prompt: input.prompt, abortSignal: input.signal })
}

async function* defaultStreamWriting(prompt: string, signal?: AbortSignal) {
  const result = streamText({
    model: createDeepSeekModel(),
    prompt,
    abortSignal: signal,
    maxRetries: 0,
  })
  for await (const chunk of result.textStream) yield chunk
}

export function createWritingModel(dependencies: {
  runResearchAgent?: RunResearchAgent
  streamWriting?: StreamWriting
} = {}) {
  const runResearchAgent = dependencies.runResearchAgent ?? defaultRunResearchAgent
  const streamWriting = dependencies.streamWriting ?? defaultStreamWriting
  return {
    async research(input: {
      requirement: string
      documentContext: CompletionDocumentContext
      skills: WritingSkillCatalogItem[]
      signal?: AbortSignal
      onCall?: (call: WritingResearchCall) => void
    }) {
      const toolbox = createWritingResearchToolbox(input.skills, input.onCall)
      const prompt = buildWritingResearchPrompt({
        requirement: input.requirement,
        documentContext: input.documentContext,
        skills: input.skills.map(skill => ({
          skillId: skill.id,
          versionId: skill.currentVersionId,
          name: skill.name,
          summary: skill.summary,
        })),
      })
      await runResearchAgent({ prompt, tools: toolbox, signal: input.signal })
      const result = toolbox.snapshot()
      if (!result.finished) throw new Error("Writing research agent did not call finishResearch")
      return result
    },
    async *generate(input: {
      requirement: string
      documentContext: CompletionDocumentContext
      loadedSkills: LoadedWritingSkill[]
      signal?: AbortSignal
    }) {
      const prompt = buildWritingGenerationPrompt({
        requirement: input.requirement,
        documentContext: input.documentContext,
        sources: input.loadedSkills,
      })
      for await (const chunk of streamWriting(prompt, input.signal)) yield chunk
    },
  }
}

export type WritingModel = ReturnType<typeof createWritingModel>
