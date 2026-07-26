import { describe, expect, it } from "vitest"
import { applyWritingEvent, taskActions } from "./sidepanel-model"

describe("writing side-panel model", () => {
  it("permits insertion only for completed unconsumed tasks with a live anchor", () => {
    expect(taskActions({ status: "completed", anchorConsumed: false, insertable: true } as any, { anchorValid: true })).toContain("insert")
    expect(taskActions({ status: "failed", anchorConsumed: false } as any, { anchorValid: true })).not.toContain("insert")
    expect(taskActions({ status: "completed", anchorConsumed: false, draft: "完成稿" } as any, { anchorValid: false })).toEqual(expect.arrayContaining(["copy", "delete"]))
  })

  it("appends each event once and does not overwrite a user's terminal edit", () => {
    const initial = { task: { status: "generating", draft: "" } as any, lastSequence: 0, edited: false }
    const streamed = applyWritingEvent(initial, { taskId: "t", sequence: 1, event: { type: "draft-append", text: "正文" } })
    const duplicate = applyWritingEvent(streamed, { taskId: "t", sequence: 1, event: { type: "draft-append", text: "正文" } })
    expect(duplicate.task.draft).toBe("正文")
    const edited = { ...duplicate, edited: true, task: { ...duplicate.task, editedText: "用户改稿" } }
    const completed = applyWritingEvent(edited, { taskId: "t", sequence: 2, event: { type: "completed", text: "模型终稿" } })
    expect(completed.task.editedText).toBe("用户改稿")
  })
})
