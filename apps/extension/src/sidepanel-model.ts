import type { WritingTask, WritingTaskStreamEnvelope } from "@browser-distill/shared"

export type WritingCardState = {
  task: WritingTask
  lastSequence: number
  edited: boolean
}

export type WritingTaskAction = "insert" | "copy" | "delete" | "cancel" | "retry"

export function taskActions(task: WritingTask, options: { anchorValid: boolean }): WritingTaskAction[] {
  const actions: WritingTaskAction[] = []
  if (task.draft || task.editedText) actions.push("copy")
  if (["preparing", "researching", "generating"].includes(task.status)) actions.push("cancel")
  if (["failed", "cancelled"].includes(task.status)) actions.push("retry")
  if (task.status === "completed" && !task.anchorConsumed && task.insertable && options.anchorValid)
    actions.push("insert")
  actions.push("delete")
  return actions
}

export function applyWritingEvent(
  state: WritingCardState,
  envelope: WritingTaskStreamEnvelope,
): WritingCardState {
  if (envelope.sequence <= state.lastSequence) return state
  const event = envelope.event
  let task = state.task
  if (event.type === "status") task = { ...task, status: event.status }
  else if (event.type === "research-call") {
    task = { ...task, research: { ...task.research, calls: [...task.research.calls, event.call] } }
  } else if (event.type === "draft-append") task = { ...task, draft: `${task.draft}${event.text}` }
  else if (event.type === "completed") {
    task = {
      ...task,
      status: "completed",
      draft: event.text,
      editedText: state.edited ? task.editedText : event.text,
      insertable: true,
    }
  } else if (event.type === "failed") task = { ...task, status: "failed", error: event.message, insertable: false }
  else if (event.type === "cancelled") task = { ...task, status: "cancelled", insertable: false }
  return { ...state, task, lastSequence: envelope.sequence }
}

export const activeWritingTaskCount = (tasks: WritingTask[]) =>
  tasks.filter(task => ["preparing", "researching", "generating"].includes(task.status)).length
