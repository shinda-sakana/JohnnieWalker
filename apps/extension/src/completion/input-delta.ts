import type { EditorContext, InputEditorChange } from "./editor"

type CaretContext = Pick<EditorContext, "before" | "after">

export function derivePureInsertion(
  previous: CaretContext,
  next: CaretContext,
  metadata: Omit<InputEditorChange, "type">,
  wasCollapsed: boolean,
) {
  if (!wasCollapsed || metadata.isComposing || previous.after !== next.after) return
  if (
    metadata.inputType &&
    (!metadata.inputType.startsWith("insert") || metadata.inputType === "insertReplacementText")
  )
    return
  if (previous.before === next.before) return

  const hinted = metadata.data
  if (hinted) {
    if (!next.before.endsWith(hinted)) return
    const retainedPrefix = next.before.slice(0, -hinted.length)
    return previous.before.endsWith(retainedPrefix) ? hinted : undefined
  }

  if (!next.before.startsWith(previous.before)) return
  const inserted = next.before.slice(previous.before.length)
  return inserted || undefined
}
