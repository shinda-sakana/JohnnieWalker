import { describe, expect, it } from "vitest"
import { createWritingResearchToolbox } from "./writing-research"

const skills = [
  {
    id: "skill-1",
    domain: "example.com",
    slug: "nickname",
    name: "凯尔吸",
    summary: "昵称知识",
    currentVersionId: "version-1",
    currentVersion: {
      id: "version-1",
      skillId: "skill-1",
      files: { "SKILL.md": "尼古喵喵有个昵称，叫凯尔吸。", "references/detail.md": "完整详情" },
    },
  },
]

describe("writing research toolbox", () => {
  it("searches all Skill text but discloses snippets until the model reads a Skill", async () => {
    const toolbox = createWritingResearchToolbox(skills)

    const matches = await toolbox.searchSkills({ query: "有个昵称" })

    expect(matches).toEqual([
      expect.objectContaining({ skillId: "skill-1", name: "凯尔吸", snippets: [expect.stringContaining("有个昵称")] }),
    ])
    expect(toolbox.snapshot().sources).toEqual([])

    const loaded = await toolbox.readSkill({ skillId: "skill-1" })
    expect(loaded.files["SKILL.md"]).toContain("凯尔吸")
    expect(toolbox.snapshot().sources).toEqual([
      { skillId: "skill-1", versionId: "version-1", name: "凯尔吸", files: ["SKILL.md", "references/detail.md"] },
    ])
  })

  it("enforces eight total calls and five distinct fully loaded Skills", async () => {
    const many = Array.from({ length: 6 }, (_, index) => ({
      ...skills[0],
      id: `skill-${index}`,
      name: `Skill ${index}`,
      currentVersionId: `version-${index}`,
      currentVersion: { ...skills[0].currentVersion, id: `version-${index}`, skillId: `skill-${index}` },
    }))
    const toolbox = createWritingResearchToolbox(many)

    for (let index = 0; index < 5; index++) await toolbox.readSkill({ skillId: `skill-${index}` })
    await expect(toolbox.readSkill({ skillId: "skill-5" })).rejects.toThrow(/five/i)
    await toolbox.searchSkills({ query: "昵称" })
    await toolbox.searchSkills({ query: "知识" })
    await toolbox.searchSkills({ query: "详情" })
    await expect(toolbox.searchSkills({ query: "extra" })).rejects.toThrow(/eight/i)
  })
})
