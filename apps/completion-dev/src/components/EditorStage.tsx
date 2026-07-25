import { useLayoutEffect, useRef } from "react"
import { placeScenarioCaret } from "../editor-model"
import type { EditorKind, EditorScenario } from "../scenarios"

export function EditorStage({ kind, scenario, resetToken, onDomEvent }: { kind: EditorKind; scenario: EditorScenario; resetToken: number; onDomEvent(name: string, data: Record<string, unknown>): void }) {
  const stage = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const root = stage.current; if (!root) return
    placeScenarioCaret(root, kind, scenario)
    onDomEvent("reset", { kind, scenarioId: scenario.id })
    const names = ["beforeinput", "input", "compositionstart", "compositionend", "focus", "blur", "keydown"]
    const handler = (event: Event) => {
      if (!event.isTrusted) return
      const input = event as InputEvent; const keyboard = event as KeyboardEvent
      onDomEvent(event.type, { inputType: input.inputType, data: input.data, isComposing: input.isComposing, key: keyboard.key, target: (event.target as HTMLElement | null)?.className || (event.target as HTMLElement | null)?.tagName })
    }
    const selectionHandler = (event: Event) => {
      const anchor = document.getSelection()?.anchorNode
      if (anchor && root.contains(anchor)) handler(event)
    }
    names.forEach(name => root.addEventListener(name, handler, true)); document.addEventListener("selectionchange", selectionHandler)
    return () => { names.forEach(name => root.removeEventListener(name, handler, true)); document.removeEventListener("selectionchange", selectionHandler) }
  }, [kind, scenario, resetToken, onDomEvent])

  const blocks = scenario.initialBlocks.map((text, index) => <p key={index} data-completion-block="true">{text}</p>)
  return <div ref={stage} className="editor-stage" data-editor-kind={kind}>
    {kind === "native" && <textarea aria-label="测试编辑器" defaultValue={scenario.initialBlocks.join("\n")} />}
    {kind === "contenteditable" && <div data-generic-editor="true" contentEditable suppressContentEditableWarning>{blocks}</div>}
    {kind === "feishu" && <div className="docx-editor" data-editor-container="true">{scenario.initialBlocks.map((text, index) => <p key={index} data-completion-block="true" contentEditable suppressContentEditableWarning>{text}</p>)}</div>}
    {kind === "yuque" && <div className="ProseMirror lake-engine" role="textbox" contentEditable suppressContentEditableWarning>{blocks}</div>}
    {kind === "dingtalk" && <div className="suite-editor"><div data-editor-root="true" role="textbox" contentEditable suppressContentEditableWarning>{blocks}</div></div>}
  </div>
}
