import type { EditorKind, EditorScenario } from "./scenarios"

const descriptors = {
  native: { label: "原生文本域", selector: "textarea" },
  contenteditable: { label: "标准 ContentEditable", selector: "[data-generic-editor]" },
  feishu: { label: "飞书式分块编辑器", selector: ".docx-editor" },
  yuque: { label: "语雀式 ProseMirror", selector: ".ProseMirror.lake-engine" },
  dingtalk: { label: "钉钉式嵌套画布", selector: ".suite-editor [data-editor-root]" },
} satisfies Record<EditorKind, { label: string; selector: string }>

export const editorDescriptor = (kind: EditorKind) => descriptors[kind]

export function placeScenarioCaret(root: HTMLElement, kind: EditorKind, scenario: EditorScenario) {
  if (kind === "native") {
    const textarea = root.matches("textarea") ? root as HTMLTextAreaElement : root.querySelector("textarea")
    textarea?.focus(); textarea?.setSelectionRange(scenario.caret.offset, scenario.caret.offset)
    return
  }
  const block = root.querySelectorAll<HTMLElement>("[data-completion-block]")[scenario.caret.block]
  const node = block?.firstChild
  if (!block || !node) return
  const range = root.ownerDocument.createRange()
  range.setStart(node, Math.min(scenario.caret.offset, node.textContent?.length ?? 0)); range.collapse(true)
  const selection = root.ownerDocument.getSelection(); selection?.removeAllRanges(); selection?.addRange(range)
  ;(block.isContentEditable ? block : root).focus()
}
