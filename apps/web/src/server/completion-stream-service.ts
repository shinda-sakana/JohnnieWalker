import {
  buildFastSeedPrompt,
  completionStreamRequestSchema,
  type CompletionStreamEnvelope,
  type CompletionStreamRequest,
} from "@browser-distill/shared"
import { normalizeSeedStream } from "./completion-stream"
import type { DistillDatabase } from "@browser-distill/db"

type ExpansionTools = {
  getPageOutline(): string[][]
  readPageNode(input: { id: string }): unknown
  searchPageText(input: { query: string }): unknown[]
  listKnowledgeSkills(): unknown[]
  readKnowledgeSkillFile(input: { skillId: string; path: string }): unknown
}

function buildShortSeedContinuationPrompt(prefix: string) {
  return [
    "Continue the partial completion below.",
    "Output only the missing suffix. Do not repeat or rewrite the partial completion.",
    "Make the combined completion 60 to 90 Unicode code points and end it naturally.",
    "PARTIAL_COMPLETION:",
    prefix,
  ].join("\n")
}

export function createCompletionStreamService(deps: {
  model: {
    streamSeed(prompt: string, signal?: AbortSignal): AsyncIterable<string>
    expand?(input: { seed: string; pageContext?: CompletionStreamRequest["pageContext"] }, tools: ExpansionTools, signal?: AbortSignal): Promise<string[]>
  }
  db?: DistillDatabase
}) {
  return {
    async *open(
      raw: CompletionStreamRequest,
      signal?: AbortSignal,
    ): AsyncGenerator<CompletionStreamEnvelope> {
      const input = completionStreamRequestSchema.parse(raw)
      const scope = {
        sessionId: input.sessionId,
        requestFamilyId: input.requestFamilyId,
        anchorFingerprint: input.anchorFingerprint,
        pageContextVersion: input.pageContextVersion,
        trieRevision: input.trieRevision,
        phase: "fast-seed" as const,
      }
      let terminalCount = 0
      let seed = ""
      try {
        const prompt = buildFastSeedPrompt(input.fastContext, input.committedText)
        const chunks = deps.model.streamSeed(prompt, signal)
        for await (const event of normalizeSeedStream(
          chunks,
          "seed",
          input.trieRevision,
          prefix => deps.model.streamSeed(buildShortSeedContinuationPrompt(prefix), signal),
        )) {
          if (event.type === "append") seed += event.text
          if (event.type === "terminal") terminalCount++
          yield { ...scope, event }
        }
        yield { ...scope, event: { type: "phase-complete", terminalCount } }
        if (terminalCount && deps.model.expand) {
          const expansionScope = { ...scope, phase: "branch-expand" as const }
          const page = input.pageContext
          const tools: ExpansionTools = {
            getPageOutline: () => page?.outline ?? [],
            readPageNode: ({ id }) => page?.nodes.find(node => node.id === id) ?? { ok: false },
            searchPageText: ({ query }) => (page?.nodes ?? []).filter(node => node.text.toLowerCase().includes(query.toLowerCase())).slice(0, 10),
            listKnowledgeSkills: () => (deps.db?.listDomainSkills() ?? []).map(skill => ({ id: skill.id, name: skill.name, domain: skill.domain, summary: skill.summary })),
            readKnowledgeSkillFile: ({ skillId, path }) => {
              const skill = deps.db?.getDomainSkillById(skillId)
              const content = skill?.currentVersion.files[path]
              return content ? { ok: true, skillId, skillVersionId: skill!.currentVersionId, path, content } : { ok: false, error: "Knowledge Skill file not found" }
            },
          }
          try {
            const expanded = await deps.model.expand({ seed, pageContext: page }, tools, signal)
            let expandedCount = 0
            const seedPoints = Array.from(seed)
            for (const [index, candidate] of expanded.entries()) {
              const points = Array.from(candidate)
              if (candidate === seed || points.length < 50 || points.length > 100) continue
              let offset = 0
              while (offset < seedPoints.length && offset < points.length && seedPoints[offset] === points[offset]) offset++
              const candidateId = `branch-${index + 1}`
              yield { ...expansionScope, event: { type: "fork", candidateId, parentCandidateId: "seed", forkOffset: offset } }
              const suffix = points.slice(offset).join("")
              if (suffix) yield { ...expansionScope, event: { type: "append", candidateId, sequence: 1, text: suffix } }
              yield { ...expansionScope, event: { type: "terminal", candidateId, sequence: suffix ? 2 : 1 } }
              expandedCount++
            }
            yield { ...expansionScope, event: { type: "phase-complete", terminalCount: terminalCount + expandedCount } }
          } catch (error) {
            if (signal?.aborted) throw error
            yield { ...expansionScope, event: { type: "request-error", message: error instanceof Error ? error.message : String(error) } }
          }
        }
      } catch (error) {
        if (signal?.aborted) throw error
        yield {
          ...scope,
          event: {
            type: "request-error",
            message: error instanceof Error ? error.message : String(error),
          },
        }
      }
    },
  }
}
