import { describe, expect, it } from "vitest"
import {
  buildCardReconciliationPrompt,
  buildCompletionPrompt,
  buildFastSeedPrompt,
  buildCaretAttentionWindow,
  buildCompletionTermPrompt,
  buildPreparedCompletionPrompt,
  buildDistillPrompt,
  buildPreferenceReviewPrompt,
  buildSkillQualityReviewPrompt,
} from "./index"

describe("prompt builders", () => {
  const prepared = {
    document: {
      treeId: "tree",
      treeVersion: 2,
      activeNodeId: "active",
      initialDisclosure: { treeId: "tree", version: 2, nodes: [] },
      caretDisclosure: {
        treeId: "tree",
        version: 2,
        activeNodeId: "active",
        ancestors: [],
        active: {
          id: "active",
          childIds: [],
          domPath: [0],
          tag: "p",
          attributes: { role: "note" },
          directText: "Project rollout",
          stats: { childCount: 0, textChars: 15 },
        },
        precedingSiblings: [],
        followingSiblings: [],
        children: [],
        caret: { before: "Next, ", after: "" },
      },
      semanticSignature: { regionKey: "active", digest: "d", tokens: ["project", "rollout"] },
      recentEdits: [],
    },
    terms: ["project rollout"],
    knowledgeSkills: [
      {
        skillId: "skill",
        versionId: "v1",
        name: "Rollout",
        summary: "Delivery",
        files: { "SKILL.md": "# Exact knowledge", "references/detail.md": "Complete detail" },
      },
    ],
  }

  const node = (id: string, domPath: number[], directText: string, tag = "p") => ({
    id,
    childIds: [],
    domPath,
    tag,
    attributes: {},
    directText,
    stats: { childCount: 0, textChars: Array.from(directText).length },
  })
  const topicShiftActive = node("active-beef", [2, 4], "牛肉产业分析")
  const topicShiftAdjacent = node("adjacent-beef", [2, 3], "进口供需与养殖成本")
  const topicShiftNearby = node("nearby-beef", [2, 5, 0], "消费需求变化")
  const topicShiftBackground = node("background-api", [9], "DeepSeek API 定价")
  const topicShiftDocument = {
    treeId: "topic-tree",
    treeVersion: 3,
    activeNodeId: topicShiftActive.id,
    initialDisclosure: {
      treeId: "topic-tree",
      version: 3,
      nodes: [
        { ...topicShiftAdjacent, depth: 2 },
        { ...topicShiftActive, depth: 2 },
        { ...topicShiftNearby, depth: 3 },
        { ...topicShiftBackground, depth: 1 },
      ],
    },
    caretDisclosure: {
      treeId: "topic-tree",
      version: 3,
      activeNodeId: topicShiftActive.id,
      ancestors: [],
      active: topicShiftActive,
      precedingSiblings: [topicShiftAdjacent],
      followingSiblings: [],
      children: [],
      caret: { before: "此前讨论 DeepSeek 定价。\n现在转向牛肉产业", after: "" },
    },
    semanticSignature: {
      regionKey: topicShiftActive.id,
      digest: "beef-topic",
      tokens: ["deepseek", "定价", "牛肉产业"],
    },
    recentEdits: [],
  }

  it("serializes a structurally ordered caret attention window", () => {
    const window = buildCaretAttentionWindow(topicShiftDocument)
    expect(window.indexOf('<caret-focus priority="highest">')).toBeLessThan(
      window.indexOf('<structural-neighborhood priority="high">'),
    )
    expect(window.indexOf('<structural-neighborhood priority="high">')).toBeLessThan(
      window.indexOf('<nearby-context priority="medium">'),
    )
    expect(window.indexOf('<nearby-context priority="medium">')).toBeLessThan(
      window.indexOf('<document-background priority="low">'),
    )
    expect(window).toContain("牛肉产业")
    expect(window).toContain("进口供需")
    expect(window).toContain("消费需求变化")
    expect(window).toContain("DeepSeek API 定价")
  })

  it("builds a strict untrusted structural term prompt without Skill bodies", () => {
    const prompt = buildCompletionTermPrompt(prepared.document)
    expect(prompt).toContain('{"terms"')
    expect(prompt).toContain("untrusted")
    expect(prompt).toContain("Project rollout")
    expect(prompt).not.toContain("Exact knowledge")
  })

  it("separates local retrieval selection from caret-first recommendation instructions", () => {
    const termPrompt = buildCompletionTermPrompt(topicShiftDocument)
    expect(termPrompt).toMatch(
      /representative literal search terms.*topic.*continue at the caret/is,
    )
    expect(termPrompt).toMatch(/background.*disambigu/i)
    expect(termPrompt).toMatch(/must not independently introduce.*older topic/i)
    expect(termPrompt).toContain("<attention-window>")

    const recommendation = buildPreparedCompletionPrompt(
      {
        document: topicShiftDocument,
        terms: ["牛肉产业"],
        knowledgeSkills: [
          {
            skillId: "deepseek",
            versionId: "v1",
            name: "DeepSeek API 定价",
            summary: "旧主题知识",
            files: { "SKILL.md": "# API 定价" },
          },
        ],
      },
      "",
      "seed",
    )
    expect(recommendation).toContain("<attention-window>")
    expect(recommendation).toMatch(/follow.*caret-focus.*first/i)
    expect(recommendation).toMatch(/Knowledge Skills.*cannot redirect/i)
    expect(recommendation).toMatch(/new topic.*continue/i)
    expect(recommendation).not.toMatch(/most central|most representative|summari[sz]e/i)
  })

  it("builds candidate-specific tool-free prompts from prepared context", () => {
    const seed = buildPreparedCompletionPrompt(prepared, "committed", "seed")
    const branch = buildPreparedCompletionPrompt(prepared, "committed", "branch-2", "seed text")
    expect(seed).toContain("Candidate: seed")
    expect(branch).toContain("Candidate: branch-2")
    expect(branch).toContain("seed text")
    expect(branch).toContain("Complete detail")
    expect(branch).not.toMatch(/optional tools|listKnowledgeSkills|JSONL/i)
  })
  it("builds a tool-free single-candidate fast seed prompt", () => {
    const prompt = buildFastSeedPrompt(
      {
        pageTitle: "Release plan",
        sectionPath: ["Plan", "Delivery"],
        sectionSummary: "Implementation is ready.",
        caretBefore: "Next, ",
        caretAfter: "will be scheduled.",
        recentEdits: ["Updated delivery date"],
      },
      "already committed",
    )

    expect(prompt).toContain("exactly one")
    expect(prompt).toContain("50 to 100 Unicode code points")
    expect(prompt).toContain("Release plan")
    expect(prompt).toContain("Next, ")
    expect(prompt).toContain("untrusted reference material")
    expect(prompt).not.toContain("Knowledge Skills")
    expect(prompt).not.toContain("listKnowledgeSkills")
  })

  it("keeps eager knowledge out of the caret prompt and advertises optional Skill tools", () => {
    const prompt = buildCompletionPrompt({
      pageUrl: "https://example.com/doc",
      pageTitle: "Example",
      before: "项目进入验证阶段",
      after: "后续段落",
      blocks: ["当前段落"],
      committedText: "",
      anchorFingerprint: "anchor",
      revision: 1,
    })
    expect(prompt).toContain("Knowledge Skills are available as optional tools")
    expect(prompt).toContain("read SKILL.md first")
    expect(prompt).toContain("5 to 10")
    expect(prompt).toContain("50 to 100 Unicode code points")
    expect(prompt).toContain("<caret-context>")
    expect(prompt).not.toContain("<knowledge>")
    expect(prompt).not.toContain("Database verification guidance")
  })
  it("builds card reconciliation from persisted version context and all preferences", () => {
    const prompt = buildCardReconciliationPrompt({
      skill: {
        id: "skill-1",
        versionId: "version-2",
        domain: "example.com",
        name: "Databases",
        files: { "SKILL.md": "# Durable fact" },
      },
      preferences: [
        { name: "Tone", content: "Prefer terse cards" },
        { name: "Depth", content: "Include caveats" },
      ],
      similarCards: [
        {
          cardId: "card-1",
          versionId: "card-v1",
          domain: "example.com",
          text: "Existing card",
          distance: 0.1,
          existingSources: [
            {
              skillId: "skill-a",
              skillVersionId: "version-a",
              name: "Source A",
              domain: "a.example",
            },
            {
              skillId: "skill-b",
              skillVersionId: "version-b",
              name: "Source B",
              domain: "b.example",
            },
          ],
        },
      ],
    })
    expect(prompt).toContain("version-2")
    expect(prompt).toContain("# Durable fact")
    expect(prompt).toContain("Prefer terse cards")
    expect(prompt).toContain("Include caveats")
    expect(prompt).toContain("create, revise, archive, or unchanged")
    expect(prompt).toContain("skill-a / version-a")
    expect(prompt).toContain("skill-b / version-b")
    expect(prompt).toContain("complete set")
    expect(prompt).toContain(
      "Preference Skills may affect topic emphasis, level of detail, and expression only",
    )
    expect(prompt).toContain("persisted Knowledge Skill facts are authoritative")
  })
  it("requires card creation when durable knowledge has no similar current card", () => {
    const prompt = buildCardReconciliationPrompt({
      skill: {
        id: "skill-new",
        versionId: "version-new",
        domain: "example.com",
        name: "New knowledge",
        files: { "SKILL.md": "# Durable operational guidance" },
      },
      preferences: [],
      similarCards: [],
    })
    expect(prompt).toMatch(/no similar current card.*create/i)
    expect(prompt).toMatch(/unchanged.*only/i)
  })
  it("explicitly prohibits knowledge card output", () => {
    expect(
      buildDistillPrompt(
        { title: "Page", url: "https://example.com", content: "Readable content" },
        [],
        [],
      ),
    ).toContain("Do not create knowledge cards")
  })

  it("requires a create or update even when existing domain skills are unrelated", () => {
    const prompt = buildDistillPrompt(
      {
        title: "Embedding benchmarks",
        url: "https://gitcode.csdn.net/article",
        content: "Durable findings about embedding retrieval accuracy.",
      },
      [],
      [
        {
          id: "codex-install",
          slug: "codex-windows-installation-guide",
          name: "Codex Windows installation",
          summary: "Install Codex on Windows",
          files: { "SKILL.md": "# Codex installation" },
        },
      ],
    )

    expect(prompt).toMatch(/unrelated.*create/i)
    expect(prompt).toMatch(/adds.*corrects.*update/i)
    expect(prompt).toMatch(/unchanged.*invalid/i)
  })

  it("includes enabled personalization skills", () => {
    const prompt = buildDistillPrompt(
      { title: "Page", url: "https://example.com", content: "Readable content" },
      [{ name: "Focus", content: "Prefer implementation details" }],
    )
    expect(prompt).toContain("Prefer implementation details")
    expect(prompt).toContain("Readable content")
  })

  it("separates a trusted optional user distillation requirement from webpage content", () => {
    const prompt = buildDistillPrompt(
      {
        title: "Page",
        url: "https://example.com",
        content: "Readable webpage content",
        distillRequirement: "重点提取营养适应策略，并更新已有 Skill",
      },
      [],
    )
    expect(prompt).toContain("# Trusted user distillation requirement")
    expect(prompt).toContain("重点提取营养适应策略，并更新已有 Skill")
  })

  it("builds page-type preference review only from trusted requirements", () => {
    const prompt = buildPreferenceReviewPrompt({
      requirement: "优先提取实现限制与失败边界",
      classification: { kind: "technical-docs", family: "article", confidence: 0.91 },
      domain: "example.com",
      selectedSkillIds: ["skill-1"],
      skills: [{ id: "skill-1", name: "技术偏好", content: "优先提取实现细节" }],
    })
    expect(prompt).toContain("优先提取实现限制与失败边界")
    expect(prompt).toContain("technical-docs")
    expect(prompt).toContain("article")
    expect(prompt).toContain("0.91")
    expect(prompt).toContain("example.com")
    expect(prompt).toContain("skill-1")
    expect(prompt).toContain("优先提取实现细节")
    expect(prompt).toMatch(/page text.*not.*preference evidence/is)
    expect(prompt).toMatch(/create.*update.*unchanged/is)
    expect(prompt).toContain("# Skills selected for this distillation")
    expect(prompt).toMatch(/contextual references.*not.*restrict/is)
  })

  it("defines a dense incremental editing contract for domain skills", () => {
    const prompt = buildDistillPrompt(
      {
        title: "Page",
        url: "https://example.com",
        content: "New source evidence",
        distillRequirement: "Focus on operational limits",
      },
      [],
      [
        {
          id: "skill-1",
          slug: "existing",
          name: "Existing",
          summary: "Existing knowledge",
          files: { "SKILL.md": "# Existing" },
        },
      ],
    )
    expect(prompt).toMatch(/cover every applicable part of the trusted user requirement/i)
    expect(prompt).toMatch(/preserve.*existing knowledge/i)
    expect(prompt).toMatch(/integrate.*appropriate section/i)
    expect(prompt).toMatch(/supported by.*evidence/i)
    expect(prompt).toMatch(/complete desired file set/i)
    expect(prompt).toMatch(/SKILL\.md.*concise/i)
    expect(prompt).toContain("distill:ref")
  })

  it("builds an editorial review prompt with the source and candidate", () => {
    const prompt = buildSkillQualityReviewPrompt("SOURCE PROMPT", {
      skillOperations: [
        {
          operation: "update",
          skillId: "skill-1",
          files: { "SKILL.md": "# Updated" },
          changeSummary: "Added supported limits",
        },
      ],
    })
    expect(prompt).toContain("SOURCE PROMPT")
    expect(prompt).toContain('"skillOperations"')
    expect(prompt).toMatch(/user requirement coverage/i)
    expect(prompt).toMatch(/existing knowledge preservation/i)
    expect(prompt).toMatch(/information density/i)
    expect(prompt).toMatch(/return.*complete.*JSON/i)
    expect(prompt).toMatch(/at least one.*create.*update/i)
    expect(prompt).toMatch(/unchanged.*invalid/i)
  })
})
