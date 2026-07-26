import type { WritingTask, WritingTaskStatus } from "@browser-distill/shared"

export type WritingHistoryFilter = { query: string; status: "all" | WritingTaskStatus }
export type WritingHistoryAction = "copy" | "retry" | "delete"

export function filterWritingTasks(tasks: WritingTask[], filter: WritingHistoryFilter) {
  const query = filter.query.trim().toLocaleLowerCase()
  return tasks.filter(task => {
    if (filter.status !== "all" && task.status !== filter.status) return false
    if (!query) return true
    return [task.pageTitle, task.pageUrl, task.requirement, task.editedText, task.draft]
      .join("\n")
      .toLocaleLowerCase()
      .includes(query)
  })
}

export function writingHistoryActions(task: WritingTask): WritingHistoryAction[] {
  if (task.status === "failed" || task.status === "cancelled") return ["retry", "delete"]
  if (task.status === "completed") return ["copy", "delete"]
  return ["delete"]
}
