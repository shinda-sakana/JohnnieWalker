import type { DomainSkill } from "@browser-distill/db"
import {
  buildCompletionTermPrompt,
  completionDocumentContextSchema,
  type CompletionDocumentContext,
  type PreparedCompletionContext,
  type PreparedKnowledgeSkill,
  type SemanticContextSignature,
} from "@browser-distill/shared"
import type { CompletionDiagnosticScope, CompletionDiagnosticSink } from "./completion-diagnostics"

type SkillSource = Pick<DomainSkill, "id" | "name" | "summary" | "currentVersionId" | "currentVersion">

const normalized = (value: string) => value.normalize("NFKC").toLocaleLowerCase()
const occurrences = (text: string, term: string) => {
  let count = 0
  let offset = 0
  while ((offset = text.indexOf(term, offset)) >= 0) {
    count++
    offset += Math.max(1, term.length)
  }
  return count
}

export function grepKnowledgeSkills(
  skills: SkillSource[],
  terms: string[],
  limit = 3,
): PreparedKnowledgeSkill[] {
  const needles = [...new Set(terms.map(normalized).map(term => term.trim()).filter(Boolean))]
  return skills.map(skill => {
    const name = normalized(skill.name)
    const summary = normalized(skill.summary)
    const skillRoot = normalized(skill.currentVersion.files["SKILL.md"] ?? "")
    const paths = normalized(Object.keys(skill.currentVersion.files).join("\n"))
    const allFiles = normalized(Object.values(skill.currentVersion.files).join("\n"))
    let coverage = 0
    let score = 0
    for (const term of needles) {
      const count = occurrences(`${name}\n${summary}\n${paths}\n${allFiles}`, term)
      if (!count) continue
      coverage++
      score += Math.min(count, 5) * 2
      if (name.includes(term)) score += 40
      if (summary.includes(term)) score += 25
      if (skillRoot.includes(term)) score += 20
      if (paths.includes(term)) score += 10
      if (term.includes(" ")) score += 15
    }
    score += coverage * 1_000
    return { skill, score, coverage }
  })
    .filter(item => item.coverage > 0)
    .sort((left, right) => right.score - left.score || left.skill.id.localeCompare(right.skill.id))
    .slice(0, limit)
    .map(({ skill }) => ({
      skillId: skill.id,
      versionId: skill.currentVersionId,
      name: skill.name,
      summary: skill.summary,
      files: { ...skill.currentVersion.files },
    }))
}

export function isCompatibleSemanticContext(
  previous: SemanticContextSignature,
  next: SemanticContextSignature,
) {
  if (previous.regionKey !== next.regionKey) return false
  const before = new Set(previous.tokens.map(normalized))
  const after = new Set(next.tokens.map(normalized))
  const union = new Set([...before, ...after])
  if (!union.size) return true
  let intersection = 0
  before.forEach(token => { if (after.has(token)) intersection++ })
  return intersection / union.size >= 0.8
}

type CacheEntry = {
  treeId: string
  signature: SemanticContextSignature
  terms: string[]
  knowledgeSkills: PreparedKnowledgeSkill[]
}

export function createCompletionContextService(options: {
  db: { listDomainSkills(): SkillSource[] }
  model: { completionTerms(prompt: string, signal?: AbortSignal): Promise<string[]> }
  cacheSize?: number
  diagnostic?: CompletionDiagnosticSink
}) {
  const cache: CacheEntry[] = []
  const cacheSize = Math.max(1, options.cacheSize ?? 32)

  return {
    async prepare(input: CompletionDocumentContext, signal?: AbortSignal, scope?: CompletionDiagnosticScope): Promise<PreparedCompletionContext> {
      const document = completionDocumentContextSchema.parse(input)
      signal?.throwIfAborted()
      const skills = options.db.listDomainSkills()
      const emit = (name: string, data: Record<string, unknown>) => {
        if (!scope) return
        try { options.diagnostic?.(scope, name, data) } catch {}
      }
      emit("knowledge-scan-start", { treeId: document.treeId, treeVersion: document.treeVersion, availableSkillCount: skills.length })
      const currentVersions = new Map(skills.map(skill => [skill.id, skill.currentVersionId]))
      const hitIndex = cache.findIndex(entry =>
        entry.treeId === document.treeId &&
        isCompatibleSemanticContext(entry.signature, document.semanticSignature) &&
        entry.knowledgeSkills.every(skill => currentVersions.get(skill.skillId) === skill.versionId))
      if (hitIndex >= 0) {
        const [hit] = cache.splice(hitIndex, 1)
        cache.push(hit)
        const knowledgeSkills = hit.knowledgeSkills.map(skill => ({ ...skill, files: { ...skill.files } }))
        emit("knowledge-cache-hit", { termCount: hit.terms.length, matchedSkills: knowledgeSkills.map(skill => ({ skillId: skill.skillId, versionId: skill.versionId })) })
        emit("knowledge-scan-complete", { availableSkillCount: skills.length, matchedSkills: knowledgeSkills.map(skill => ({ skillId: skill.skillId, versionId: skill.versionId })) })
        return { document, terms: hit.terms.slice(), knowledgeSkills }
      }
      emit("knowledge-terms-start", {})
      const terms = await options.model.completionTerms(buildCompletionTermPrompt(document), signal)
      emit("knowledge-terms-complete", { termCount: terms.length })
      signal?.throwIfAborted()
      const knowledgeSkills = grepKnowledgeSkills(skills, terms, 3)
      emit("knowledge-scan-complete", {
        availableSkillCount: skills.length,
        matchedSkills: knowledgeSkills.map(skill => ({ skillId: skill.skillId, versionId: skill.versionId })),
      })
      cache.push({ treeId: document.treeId, signature: document.semanticSignature, terms: terms.slice(), knowledgeSkills })
      if (cache.length > cacheSize) cache.shift()
      return { document, terms, knowledgeSkills }
    },
    clear() { cache.length = 0 },
  }
}

export type CompletionContextService = ReturnType<typeof createCompletionContextService>
