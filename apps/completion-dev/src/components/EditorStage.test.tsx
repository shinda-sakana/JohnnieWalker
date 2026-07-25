import { fireEvent, render } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { SCENARIOS, type EditorKind } from "../scenarios"
import { EditorStage } from "./EditorStage"

describe("EditorStage", () => {
  it.each([["feishu", ".docx-editor"], ["yuque", ".ProseMirror.lake-engine"], ["dingtalk", ".suite-editor [data-editor-root]"]] as const)("renders the %s selector", (kind, selector) => {
    const { container } = render(<EditorStage kind={kind} scenario={SCENARIOS[0]} resetToken={0} onDomEvent={vi.fn()} />)
    expect(container.querySelector(selector)).not.toBeNull()
  })
  it("places the native caret at the fixture offset", () => {
    const { getByRole } = render(<EditorStage kind="native" scenario={SCENARIOS[0]} resetToken={0} onDomEvent={vi.fn()} />)
    expect((getByRole("textbox") as HTMLTextAreaElement).selectionStart).toBe(SCENARIOS[0].caret.offset)
  })
  it.each(["native", "contenteditable", "feishu", "yuque", "dingtalk"] as EditorKind[])("emits reset for %s", kind => {
    const listener = vi.fn(); render(<EditorStage kind={kind} scenario={SCENARIOS[0]} resetToken={0} onDomEvent={listener} />)
    expect(listener).toHaveBeenCalledWith("reset", expect.objectContaining({ kind }))
  })
  it("does not record input from playground controls", () => {
    const listener = vi.fn(); render(<EditorStage kind="native" scenario={SCENARIOS[0]} resetToken={0} onDomEvent={listener} />)
    const control = document.createElement("input"); document.body.append(control); fireEvent.input(control, { target: { value: "private" } })
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
