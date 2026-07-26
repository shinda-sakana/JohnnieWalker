import { describe, expect, it } from "vitest"
import { buildWritingGenerationPrompt, buildWritingResearchPrompt } from "./writing-prompt"

const node = {
  id: "node-1",
  childIds: [],
  domPath: [0],
  tag: "p",
  attributes: {},
  directText: "牛肉产业进入新周期",
  stats: { childCount: 0, textChars: 9 },
}

const documentContext = {
  treeId: "tree-1",
  treeVersion: 1,
  activeNodeId: "node-1",
  initialDisclosure: { treeId: "tree-1", version: 1, nodes: [{ ...node, depth: 0 }] },
  caretDisclosure: {
    treeId: "tree-1",
    version: 1,
    activeNodeId: "node-1",
    ancestors: [],
    active: node,
    precedingSiblings: [],
    followingSiblings: [],
    children: [],
    caret: { before: "牛肉产业", after: "进入新周期" },
  },
  semanticSignature: { regionKey: "region", digest: "digest", tokens: ["牛肉产业"] },
  recentEdits: [],
}

describe("writing prompts", () => {
  it("gives trusted requirement and caret attention priority while exposing only Skill metadata", () => {
    const prompt = buildWritingResearchPrompt({
      requirement: "分析供需和价格变化",
      documentContext,
      skills: [{ skillId: "s1", versionId: "v1", name: "牛肉产业", summary: "产业知识" }],
    })

    expect(prompt).toContain('<user-requirement trust="trusted" priority="highest">')
    expect(prompt).toContain('<attention-window priority="high">')
    expect(prompt).toContain("分析供需和价格变化")
    expect(prompt).toContain("牛肉产业")
    expect(prompt).toContain("最多 8 次")
    expect(prompt).toContain("最多完整读取 5 个")
    expect(prompt).not.toContain("SKILL.md\n产业知识")
  })

  it("requires adaptive-length plain text from only fully loaded Skill files", () => {
    const prompt = buildWritingGenerationPrompt({
      requirement: "写完整的产业分析",
      documentContext,
      sources: [{
        skillId: "s1",
        versionId: "v1",
        name: "牛肉产业",
        files: { "SKILL.md": "完整知识内容" },
      }],
    })

    expect(prompt).toContain("完整知识内容")
    expect(prompt).toContain("仅输出可直接插入文档的纯文本")
    expect(prompt).toContain("自行判断合适篇幅")
    expect(prompt).not.toMatch(/50\s*(?:到|-|~)\s*100/)
  })
})
