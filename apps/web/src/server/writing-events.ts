import type { DistillDatabase, StoredWritingTaskEvent } from "@browser-distill/db"
import type { WritingTaskEvent } from "@browser-distill/shared"

export function createWritingTaskEventHub(db: DistillDatabase) {
  const listeners = new Map<string, Set<(event: StoredWritingTaskEvent) => void>>()
  return {
    publish(taskId: string, event: WritingTaskEvent) {
      const existing = db.listWritingTaskEvents(taskId)
      const sequence = (existing.at(-1)?.sequence ?? 0) + 1
      const persisted = db.appendWritingTaskEvent(taskId, { sequence, event })
      for (const listener of listeners.get(taskId) ?? []) {
        try { listener(persisted) } catch { /* subscribers cannot fail task execution */ }
      }
      return persisted
    },
    subscribe(taskId: string, afterSequence: number, listener: (event: StoredWritingTaskEvent) => void) {
      for (const event of db.listWritingTaskEvents(taskId, afterSequence)) listener(event)
      const taskListeners = listeners.get(taskId) ?? new Set()
      taskListeners.add(listener)
      listeners.set(taskId, taskListeners)
      return () => {
        taskListeners.delete(listener)
        if (!taskListeners.size) listeners.delete(taskId)
      }
    },
  }
}

export type WritingTaskEventHub = ReturnType<typeof createWritingTaskEventHub>
