import {
  buildFastSeedPrompt,
  completionStreamRequestSchema,
  splitCompletionAppendText,
  streamedCandidateSafetyCapCodePoints,
  type CompletionStreamEnvelope,
  type CompletionStreamRequest,
} from "@browser-distill/shared"
import { normalizeSeedStream } from "./completion-stream"
import { parseExpansionJsonl } from "./completion-expansion-stream"
import type { DistillDatabase } from "@browser-distill/db"

const maxExpansionBranches = 2

type ExpansionTools = {
  getPageOutline(): string[][]
  readPageNode(input: { id: string }): unknown
  searchPageText(input: { query: string }): unknown[]
  listKnowledgeSkills(): unknown[]
  readKnowledgeSkillFile(input: { skillId: string; path: string }): unknown
}

export function createCompletionStreamService(deps: {
  model: {
    streamSeed(prompt: string, signal?: AbortSignal): AsyncIterable<string>
    streamExpansion?(
      input: { seed: string; pageContext?: CompletionStreamRequest["pageContext"] },
      tools: ExpansionTools,
      signal?: AbortSignal,
    ): AsyncIterable<string>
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
        for await (const event of normalizeSeedStream(chunks, "seed", input.trieRevision)) {
          if (event.type === "append") seed += event.text
          if (event.type === "terminal") terminalCount++
          if (signal?.aborted) return
          yield { ...scope, event }
        }
        if (signal?.aborted) return
        yield { ...scope, event: { type: "phase-complete", terminalCount } }
        if (signal?.aborted) return
        if (terminalCount && deps.model.streamExpansion) {
          const expansionScope = { ...scope, phase: "branch-expand" as const }
          const page = input.pageContext
          const tools: ExpansionTools = {
            getPageOutline: () => page?.outline ?? [],
            readPageNode: ({ id }) => page?.nodes.find(node => node.id === id) ?? { ok: false },
            searchPageText: ({ query }) =>
              (page?.nodes ?? [])
                .filter(node => node.text.toLowerCase().includes(query.toLowerCase()))
                .slice(0, 10),
            listKnowledgeSkills: () =>
              (deps.db?.listDomainSkills() ?? []).map(skill => ({
                id: skill.id,
                name: skill.name,
                domain: skill.domain,
                summary: skill.summary,
              })),
            readKnowledgeSkillFile: ({ skillId, path }) => {
              const skill = deps.db?.getDomainSkillById(skillId)
              const content = skill?.currentVersion.files[path]
              return content
                ? { ok: true, skillId, skillVersionId: skill!.currentVersionId, path, content }
                : { ok: false, error: "Knowledge Skill file not found" }
            },
          }
          const branches = new Map<
            number,
            {
              emittedText: string
              forked: boolean
              nextSequence: number
              failed: boolean
              terminal: boolean
            }
          >()
          try {
            const parsed = parseExpansionJsonl(
              deps.model.streamExpansion({ seed, pageContext: page }, tools, signal),
            )
            const terminalTexts = new Set([seed])
            let expandedCount = 0
            const seedPoints = Array.from(seed)
            for await (const parsedEvent of parsed) {
              if (signal?.aborted) return
              if (parsedEvent.candidateIndex >= maxExpansionBranches) continue
              const candidateId = `branch-${parsedEvent.candidateIndex + 1}`
              const branch = branches.get(parsedEvent.candidateIndex) ?? {
                emittedText: "",
                forked: false,
                nextSequence: 1,
                failed: false,
                terminal: false,
              }
              branches.set(parsedEvent.candidateIndex, branch)

              if (parsedEvent.type === "candidate-error") {
                if (!branch.failed) {
                  branch.failed = true
                  if (signal?.aborted) return
                  yield {
                    ...expansionScope,
                    event: { type: "candidate-error", candidateId, message: parsedEvent.message },
                  }
                }
                continue
              }
              if (branch.failed) continue

              const candidatePoints = Array.from(parsedEvent.text)
              const failCandidate = (message: string) => {
                branch.failed = true
                return {
                  ...expansionScope,
                  event: { type: "candidate-error" as const, candidateId, message },
                }
              }
              if (candidatePoints.length > streamedCandidateSafetyCapCodePoints) {
                if (signal?.aborted) return
                yield failCandidate(
                  `Expansion candidate exceeds ${streamedCandidateSafetyCapCodePoints} Unicode code points`,
                )
                continue
              }
              if (parsedEvent.type === "terminal" && terminalTexts.has(parsedEvent.text)) {
                if (signal?.aborted) return
                yield failCandidate("Duplicate expansion candidate")
                continue
              }

              if (!branch.forked) {
                let offset = 0
                while (
                  offset < seedPoints.length &&
                  offset < candidatePoints.length &&
                  seedPoints[offset] === candidatePoints[offset]
                )
                  offset++
                branch.forked = true
                branch.emittedText = seedPoints.slice(0, offset).join("")
                if (signal?.aborted) return
                yield {
                  ...expansionScope,
                  event: {
                    type: "fork",
                    candidateId,
                    parentCandidateId: "seed",
                    forkOffset: offset,
                  },
                }
              }

              if (!parsedEvent.text.startsWith(branch.emittedText)) {
                if (signal?.aborted) return
                yield failCandidate("Expansion preview changed previously emitted text")
                continue
              }
              const delta = parsedEvent.text.slice(branch.emittedText.length)
              if (delta) {
                for (const text of splitCompletionAppendText(delta)) {
                  if (signal?.aborted) return
                  yield {
                    ...expansionScope,
                    event: {
                      type: "append",
                      candidateId,
                      sequence: branch.nextSequence++,
                      text,
                    },
                  }
                }
                branch.emittedText = parsedEvent.text
              }
              if (parsedEvent.type === "terminal") {
                if (signal?.aborted) return
                yield {
                  ...expansionScope,
                  event: { type: "terminal", candidateId, sequence: branch.nextSequence++ },
                }
                terminalTexts.add(parsedEvent.text)
                branch.terminal = true
                expandedCount++
              }
            }
            if (!signal?.aborted)
              yield {
                ...expansionScope,
                event: { type: "phase-complete", terminalCount: terminalCount + expandedCount },
              }
          } catch (error) {
            if (signal?.aborted) return
            for (const [candidateIndex, branch] of branches) {
              if (!branch.forked || branch.failed || branch.terminal) continue
              if (signal?.aborted) return
              branch.failed = true
              yield {
                ...expansionScope,
                event: {
                  type: "candidate-error",
                  candidateId: `branch-${candidateIndex + 1}`,
                  message: "Expansion interrupted before candidate terminal",
                },
              }
            }
            if (signal?.aborted) return
            yield {
              ...expansionScope,
              event: {
                type: "request-error",
                message: error instanceof Error ? error.message : String(error),
              },
            }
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
