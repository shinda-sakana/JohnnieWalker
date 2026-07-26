import type { WritingResearch, WritingResearchCall } from "@browser-distill/shared"

export type WritingSkillCatalogItem = {
  id: string
  domain: string
  slug: string
  name: string
  summary: string
  currentVersionId: string
  currentVersion: {
    id: string
    skillId: string
    files: Record<string, string>
  }
}

export type LoadedWritingSkill = {
  skillId: string
  versionId: string
  name: string
  files: Record<string, string>
}

const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase()

function snippetsFor(skill: WritingSkillCatalogItem, query: string) {
  const needle = normalize(query.trim())
  if (!needle) return []
  const values = [skill.name, skill.summary, skill.domain, skill.slug, ...Object.values(skill.currentVersion.files)]
  const snippets: string[] = []
  for (const value of values) {
    const normalized = normalize(value)
    const index = normalized.indexOf(needle)
    if (index < 0) continue
    const points = Array.from(value)
    const normalizedPrefix = Array.from(normalized.slice(0, index)).length
    snippets.push(points.slice(Math.max(0, normalizedPrefix - 60), normalizedPrefix + Array.from(query).length + 100).join(""))
    if (snippets.length === 3) break
  }
  return snippets
}

export function createWritingResearchToolbox(
  skills: WritingSkillCatalogItem[],
  onCall?: (call: WritingResearchCall) => void,
) {
  const calls: WritingResearchCall[] = []
  const loaded = new Map<string, LoadedWritingSkill>()
  let finished = false

  const beginCall = () => {
    if (calls.length >= 8) throw new Error("Writing research is limited to eight total tool calls")
    if (finished) throw new Error("Writing research has already finished")
  }
  const record = (call: WritingResearchCall) => {
    calls.push(call)
    onCall?.(call)
  }

  return {
    async searchSkills(input: { query: string }) {
      beginCall()
      const matches = skills.flatMap(skill => {
        const snippets = snippetsFor(skill, input.query)
        return snippets.length ? [{
          skillId: skill.id,
          versionId: skill.currentVersionId,
          name: skill.name,
          snippets,
        }] : []
      }).slice(0, 20)
      record({ type: "search", query: input.query, matches })
      return matches
    },
    async readSkill(input: { skillId: string }) {
      beginCall()
      const skill = skills.find(item => item.id === input.skillId)
      if (!skill) throw new Error("Knowledge Skill not found")
      if (!loaded.has(skill.id) && loaded.size >= 5) {
        throw new Error("Writing research may fully read at most five distinct Skills")
      }
      const value: LoadedWritingSkill = {
        skillId: skill.id,
        versionId: skill.currentVersionId,
        name: skill.name,
        files: { ...skill.currentVersion.files },
      }
      loaded.set(skill.id, value)
      record({
        type: "read",
        skillId: value.skillId,
        versionId: value.versionId,
        files: Object.keys(value.files),
      })
      return value
    },
    async finishResearch(input: { reason: string }) {
      beginCall()
      record({ type: "finish", reason: input.reason })
      finished = true
      return { finished: true }
    },
    snapshot(): { research: WritingResearch; sources: WritingResearch["sources"]; loadedSkills: LoadedWritingSkill[]; finished: boolean } {
      const loadedSkills = [...loaded.values()]
      const sources = loadedSkills.map(skill => ({
        skillId: skill.skillId,
        versionId: skill.versionId,
        name: skill.name,
        files: Object.keys(skill.files),
      }))
      return { research: { calls: [...calls], sources }, sources, loadedSkills, finished }
    },
  }
}

export type WritingResearchToolbox = ReturnType<typeof createWritingResearchToolbox>
