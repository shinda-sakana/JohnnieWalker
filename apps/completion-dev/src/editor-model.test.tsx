import { describe, expect, it } from "vitest"
import { editorDescriptor } from "./editor-model"

describe("editor descriptors", () => {
  it.each([["feishu", ".docx-editor"], ["yuque", ".ProseMirror.lake-engine"], ["dingtalk", ".suite-editor [data-editor-root]"]] as const)("maps %s to its adapter selector", (kind, selector) => expect(editorDescriptor(kind).selector).toBe(selector))
})
