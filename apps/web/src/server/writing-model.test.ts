import { describe, expect, it, vi } from "vitest"
import { createWritingModel } from "./writing-model"

const node = {
  id: "node-1", childIds: [], domPath: [0], tag: "p", attributes: {}, directText: "光标",
  stats: { childCount: 0, textChars: 2 },
}
const documentContext = {
  treeId: "tree", treeVersion: 1, activeNodeId: "node-1",
  initialDisclosure: { treeId: "tree", version: 1, nodes: [{ ...node, depth: 0 }] },
  caretDisclosure: {
    treeId: "tree", version: 1, activeNodeId: "node-1", ancestors: [], active: node,
    precedingSiblings: [], followingSiblings: [], children: [], caret: { before: "光", after: "标" },
  },
  semanticSignature: { regionKey: "r", digest: "d", tokens: ["光标"] }, recentEdits: [],
}
const skill = {
  id: "skill-1", domain: "example.com", slug: "guide", name: "指南", summary: "摘要",
  currentVersionId: "version-1",
  currentVersion: { id: "version-1", skillId: "skill-1", files: { "SKILL.md": "知识正文" } },
}

describe("writing model", () => {
  it("lets the research runner progressively search, read, and finish", async () => {
    const runResearchAgent = vi.fn(async ({ prompt, tools }: any) => {
      expect(prompt).toContain("不要先生成一次性检索词列表")
      await tools.searchSkills({ query: "指南" })
      await tools.readSkill({ skillId: "skill-1" })
      await tools.finishResearch({ reason: "资料充分" })
    })
    const model = createWritingModel({ runResearchAgent, streamWriting: async function* () {} })

    const result = await model.research({ requirement: "写文章", documentContext, skills: [skill] })

    expect(result.research.calls.map(call => call.type)).toEqual(["search", "read", "finish"])
    expect(result.loadedSkills[0].files).toEqual({ "SKILL.md": "知识正文" })
  })

  it("streams plain-text generation with only Skills loaded during research", async () => {
    const streamWriting = vi.fn(async function* (prompt: string) {
      expect(prompt).toContain("知识正文")
      expect(prompt).toContain("仅输出可直接插入文档的纯文本")
      yield "第一段"
      yield "第二段"
    })
    const model = createWritingModel({ runResearchAgent: async () => {}, streamWriting })

    const chunks: string[] = []
    for await (const chunk of model.generate({
      requirement: "写文章", documentContext,
      loadedSkills: [{ skillId: "skill-1", versionId: "version-1", name: "指南", files: { "SKILL.md": "知识正文" } }],
    })) chunks.push(chunk)

    expect(chunks).toEqual(["第一段", "第二段"])
  })
})
