import type { DistillDatabase } from "@browser-distill/db"
import {
  buildCompletionPrompt,
  completionCandidatesSchema,
  completionRequestSchema,
  completionResponseSchema,
  type CompletionCandidateBatch,
  type CompletionRequest,
  type CompletionResponse,
} from "@browser-distill/shared"

export type CompletionSkillMetadata = {
  id: string
  name: string
  domain: string
  summary: string
  currentVersionId: string
}

export type CompletionSkillReadResult =
  | {
      ok: true
      skillId: string
      skillVersionId: string
      path: string
      content: string
    }
  | { ok: false; error: string }

export type CompletionSkillToolbox = {
  listKnowledgeSkills(): CompletionSkillMetadata[]
  readKnowledgeSkillFile(input: { skillId: string; path: string }): CompletionSkillReadResult
}

export type CompletionModel = {
  complete(
    prompt: string,
    toolbox: CompletionSkillToolbox,
  ): Promise<CompletionCandidateBatch>
}

export function createCompletionService(deps: {
  db: DistillDatabase
  model: CompletionModel
}) {
  return {
    async complete(raw: CompletionRequest): Promise<CompletionResponse> {
      const input = completionRequestSchema.parse(raw)
      const sources = new Map<
        string,
        { skillId: string; skillVersionId: string; path: string }
      >()
      const toolbox: CompletionSkillToolbox = {
        listKnowledgeSkills: () =>
          deps.db
            .listDomainSkills()
            .map(skill => ({
              id: skill.id,
              name: skill.name,
              domain: skill.domain,
              summary: skill.summary,
              currentVersionId: skill.currentVersionId,
            }))
            .sort(
              (left, right) =>
                left.domain.localeCompare(right.domain) ||
                left.name.localeCompare(right.name) ||
                left.id.localeCompare(right.id),
            ),
        readKnowledgeSkillFile: ({ skillId, path }) => {
          const skill = deps.db.getDomainSkillById(skillId)
          if (!skill) return { ok: false, error: "Knowledge Skill not found" }
          if (!Object.prototype.hasOwnProperty.call(skill.currentVersion.files, path))
            return { ok: false, error: "Knowledge Skill file not found" }
          const source = {
            skillId: skill.id,
            skillVersionId: skill.currentVersionId,
            path,
          }
          sources.set(`${source.skillId}\0${source.skillVersionId}\0${source.path}`, source)
          return {
            ok: true,
            ...source,
            content: skill.currentVersion.files[path]!,
          }
        },
      }
      const generated = completionCandidatesSchema.parse(
        await deps.model.complete(buildCompletionPrompt(input), toolbox),
      )
      const usedSources = [...sources.values()].slice(0, 10)
      return completionResponseSchema.parse({
        candidates: [...new Set(generated.candidates.map(value => value.trim()))],
        knowledgeUsed: usedSources.length > 0,
        sources: usedSources,
        anchorFingerprint: input.anchorFingerprint,
        revision: input.revision,
      })
    },
  }
}
