import { describe, expect, it, vi } from "vitest"
import {
  createWritingTaskEventDecoder,
  encodeWritingTaskEvent,
  writingTaskSchema,
} from "./writing"

const node = {
  id: "node-1",
  childIds: [],
  domPath: [0],
  tag: "p",
  attributes: {},
  directText: "上下文",
  stats: { childCount: 0, textChars: 3 },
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
    caret: { before: "上", after: "下文" },
  },
  semanticSignature: { regionKey: "region", digest: "digest", tokens: ["上下文"] },
  recentEdits: [],
}

const completedTask = {
  id: "task-1",
  pageUrl: "https://example.com/doc",
  normalizedPageUrl: "https://example.com/doc",
  pageTitle: "Doc",
  originatingTabId: 7,
  requirement: "写一段风险分析",
  status: "completed",
  anchor: { anchorId: "a1", hashId: "h1", offset: 3, documentToken: "d1", capturedAt: 10 },
  documentContext,
  research: {
    calls: [{ type: "finish", reason: "资料充分" }],
    sources: [{ skillId: "s1", versionId: "v1", name: "风险", files: ["SKILL.md"] }],
  },
  draft: "草稿",
  editedText: "编辑稿",
  insertable: true,
  anchorConsumed: false,
  createdAt: 10,
  updatedAt: 20,
  completedAt: 20,
}

describe("writing task protocol", () => {
  it("accepts a completed persisted task with research sources and edited text", () => {
    expect(writingTaskSchema.parse(completedTask).editedText).toBe("编辑稿")
  })

  it("rejects insertion eligibility for non-completed task states", () => {
    expect(() => writingTaskSchema.parse({
      ...completedTask,
      status: "generating",
      completedAt: undefined,
    })).toThrow(/insertable/i)
  })

  it("decodes newline-delimited task events split across chunks exactly once", () => {
    const onEvent = vi.fn()
    const decoder = createWritingTaskEventDecoder(onEvent)
    const encoded = encodeWritingTaskEvent({
      taskId: "task-1",
      sequence: 1,
      event: { type: "draft-append", text: "正文" },
    })
    const bytes = new TextEncoder().encode(encoded)

    decoder.push(bytes.slice(0, 9))
    expect(onEvent).not.toHaveBeenCalled()
    decoder.push(bytes.slice(9))
    decoder.finish()

    expect(onEvent).toHaveBeenCalledTimes(1)
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ sequence: 1 }))
  })
})
