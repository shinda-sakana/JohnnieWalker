import { describe, expect, it } from "vitest"
import type { WritingTask } from "@browser-distill/shared"
import { filterWritingTasks, writingHistoryActions } from "./writing-history-model"

const task = (overrides: Partial<WritingTask> = {}) => ({
  id: "task-1",
  normalizedPageUrl: "https://example.com/doc",
  pageUrl: "https://example.com/doc",
  pageTitle: "Example",
  originatingTabId: 1,
  requirement: "写一段总结",
  status: "completed",
  anchor: { anchorId: "anchor-1", hashId: "node-1", offset: 1, documentToken: "doc", capturedAt: 1 },
  documentContext: {} as WritingTask["documentContext"],
  research: { calls: [], sources: [] },
  draft: "正文",
  editedText: "正文",
  insertable: true,
  anchorConsumed: false,
  error: undefined,
  createdAt: 10,
  updatedAt: 20,
  completedAt: 20,
  ...overrides,
}) satisfies WritingTask

describe("writing history model", () => {
  it("filters by status and text across all pages", () => {
    const tasks = [task(), task({ id: "task-2", pageTitle: "牛肉产业", requirement: "写供需分析", status: "failed" })]
    expect(filterWritingTasks(tasks, { status: "failed", query: "牛肉" }).map(item => item.id)).toEqual(["task-2"])
  })

  it("never exposes document insertion from global history", () => {
    expect(writingHistoryActions(task())).toEqual(["copy", "delete"])
    expect(writingHistoryActions(task({ status: "failed" }))).toEqual(["retry", "delete"])
  })
})
