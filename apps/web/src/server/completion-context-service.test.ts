import { describe, expect, it, vi } from "vitest"
import type { CompletionDocumentContext } from "@browser-distill/shared"
import { createCompletionContextService, grepKnowledgeSkills, isCompatibleSemanticContext } from "./completion-context-service"

const documentContext = (tokens = ["project", "rollout"], regionKey = "region"): CompletionDocumentContext => ({
  treeId: "tree", treeVersion: 1, activeNodeId: "active",
  initialDisclosure: { treeId: "tree", version: 1, nodes: [] },
  caretDisclosure: {
    treeId: "tree", version: 1, activeNodeId: "active", ancestors: [],
    active: { id: "active", childIds: [], domPath: [], tag: "p", attributes: {}, directText: "project rollout", stats: { childCount: 0, textChars: 15 } },
    precedingSiblings: [], followingSiblings: [], children: [], caret: { before: "project", after: " rollout" },
  },
  semanticSignature: { regionKey, digest: tokens.join("|"), tokens }, recentEdits: [],
})

const skill = (id: string, name: string, summary: string, files: Record<string, string>, versionId = `${id}-v1`) => ({
  id, name, summary, currentVersionId: versionId, currentVersion: { id: versionId, files },
})

describe("completion context preparation", () => {
  it("ranks deterministic grep matches and copies every selected file exactly", () => {
    const skills = [
      skill("skill-d", "Other", "project project project", { "SKILL.md": "noise" }),
      skill("skill-c", "Rollout", "project rollout", { "SKILL.md": "root c", "references/c.md": "detail c" }),
      skill("skill-a", "Project rollout", "exact source", { "SKILL.md": "# Exact project rollout", "references/detail.md": "complete detail" }),
      skill("skill-b", "Project", "rollout guide", { "SKILL.md": "project", "references/b.md": "rollout" }),
      skill("skill-e", "Unrelated", "none", { "SKILL.md": "nothing" }),
    ]
    const result = grepKnowledgeSkills(skills as never, ["project rollout", "project"], 3)
    expect(result.map(item => item.skillId)).toEqual(["skill-a", "skill-c", "skill-b"])
    expect(result[0].files).toEqual({ "SKILL.md": "# Exact project rollout", "references/detail.md": "complete detail" })
  })

  it("reuses compatible same-region results and invalidates on region, tokens, or versions", async () => {
    const skills = [skill("skill-a", "Project rollout", "guide", { "SKILL.md": "project rollout" })]
    const db = { listDomainSkills: vi.fn(() => skills) }
    const model = { completionTerms: vi.fn(async () => ["project rollout"]) }
    const service = createCompletionContextService({ db: db as never, model, cacheSize: 4 })

    await service.prepare(documentContext(["a", "b", "c", "d", "e"]), undefined)
    await service.prepare(documentContext(["a", "b", "c", "d", "e", "f"]), undefined)
    expect(model.completionTerms).toHaveBeenCalledOnce()

    await service.prepare(documentContext(["a", "b", "x"], "region"), undefined)
    await service.prepare(documentContext(["a", "b", "c", "d", "e"], "other"), undefined)
    skills[0] = skill("skill-a", "Project rollout", "guide", { "SKILL.md": "updated" }, "skill-a-v2")
    await service.prepare(documentContext(["a", "b", "c", "d", "e"], "region"), undefined)
    expect(model.completionTerms).toHaveBeenCalledTimes(4)
  })

  it("uses Jaccard 0.8 as the compatibility boundary", () => {
    expect(isCompatibleSemanticContext(
      { regionKey: "r", digest: "1", tokens: ["a", "b", "c", "d"] },
      { regionKey: "r", digest: "2", tokens: ["a", "b", "c", "d", "e"] },
    )).toBe(true)
    expect(isCompatibleSemanticContext(
      { regionKey: "r", digest: "1", tokens: ["a", "b", "c"] },
      { regionKey: "r", digest: "2", tokens: ["a", "b", "x"] },
    )).toBe(false)
  })

  it("propagates term failures without starting any completion", async () => {
    const failure = new Error("term generation failed")
    const service = createCompletionContextService({
      db: { listDomainSkills: () => [] } as never,
      model: { completionTerms: vi.fn(async () => { throw failure }) },
      cacheSize: 1,
    })
    await expect(service.prepare(documentContext(), undefined)).rejects.toBe(failure)
  })

  it("continues preparation with no knowledge when completion terms are empty", async () => {
    const diagnostic = vi.fn()
    const service = createCompletionContextService({
      db: { listDomainSkills: () => [skill("skill-a", "Project", "guide", { "SKILL.md": "project" })] } as never,
      model: { completionTerms: vi.fn(async () => []) },
      diagnostic,
    })
    await expect(service.prepare(documentContext(), undefined, { diagnosticRequestId: "trace", sessionId: "session", requestFamilyId: "family" })).resolves.toMatchObject({
      terms: [], knowledgeSkills: [],
    })
    expect(diagnostic.mock.calls.map(([, name]) => name)).toEqual([
      "knowledge-scan-start", "knowledge-terms-start", "knowledge-terms-complete", "knowledge-scan-complete",
    ])
    expect(diagnostic).toHaveBeenLastCalledWith(expect.anything(), "knowledge-scan-complete", expect.objectContaining({ availableSkillCount: 1, matchedSkills: [] }))
  })

  it("reports matched Skill identities without their files or terms", async () => {
    const diagnostic = vi.fn()
    const service = createCompletionContextService({
      db: { listDomainSkills: () => [skill("skill-a", "Project rollout", "guide", { "SKILL.md": "private project rollout" })] } as never,
      model: { completionTerms: vi.fn(async () => ["project rollout"]) }, diagnostic,
    })
    await service.prepare(documentContext(), undefined, { diagnosticRequestId: "trace", sessionId: "session", requestFamilyId: "family" })
    expect(diagnostic).toHaveBeenLastCalledWith(expect.anything(), "knowledge-scan-complete", expect.objectContaining({
      matchedSkills: [{ skillId: "skill-a", versionId: "skill-a-v1" }],
    }))
    expect(JSON.stringify(diagnostic.mock.calls)).not.toContain("private project rollout")
  })
})
