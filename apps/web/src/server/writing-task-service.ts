import type { DistillDatabase } from "@browser-distill/db"
import type { WritingTaskCreate, WritingTaskStatus } from "@browser-distill/shared"
import type { WritingModel } from "./writing-model"
import { createWritingTaskEventHub } from "./writing-events"

const activeStatuses = new Set<WritingTaskStatus>(["preparing", "researching", "generating"])

export class WritingTaskConcurrencyError extends Error {
  constructor() { super("A browser tab may have at most three active writing tasks") }
}

export function createWritingTaskService(dependencies: {
  db: DistillDatabase
  model: Pick<WritingModel, "research" | "generate">
  schedule?: (run: () => Promise<void>) => void
}) {
  const { db, model } = dependencies
  const schedule = dependencies.schedule ?? (run => { void run() })
  const events = createWritingTaskEventHub(db)
  const controllers = new Map<string, AbortController>()
  const running = new Map<string, Promise<void>>()

  const setStatus = (taskId: string, status: WritingTaskStatus) => {
    db.updateWritingTask(taskId, { status })
    events.publish(taskId, { type: "status", status })
  }

  const execute = async (taskId: string) => {
    const task = db.getWritingTask(taskId)
    if (!task || !activeStatuses.has(task.status)) return
    const controller = new AbortController()
    controllers.set(taskId, controller)
    try {
      setStatus(taskId, "researching")
      const result = await model.research({
        requirement: task.requirement,
        documentContext: task.documentContext,
        skills: db.listDomainSkills(),
        signal: controller.signal,
        onCall: call => events.publish(taskId, { type: "research-call", call }),
      })
      if (controller.signal.aborted) return
      db.updateWritingTask(taskId, { research: result.research })
      setStatus(taskId, "generating")
      let draft = ""
      for await (const text of model.generate({
        requirement: task.requirement,
        documentContext: task.documentContext,
        loadedSkills: result.loadedSkills,
        signal: controller.signal,
      })) {
        if (controller.signal.aborted) return
        if (!text) continue
        draft += text
        db.updateWritingTask(taskId, { draft })
        events.publish(taskId, { type: "draft-append", text })
      }
      if (controller.signal.aborted) return
      const completedAt = Date.now()
      db.updateWritingTask(taskId, {
        status: "completed",
        draft,
        editedText: draft,
        insertable: true,
        completedAt,
      })
      events.publish(taskId, { type: "completed", text: draft })
    } catch (error) {
      if (controller.signal.aborted) return
      const message = error instanceof Error ? error.message : String(error)
      db.updateWritingTask(taskId, {
        status: "failed",
        insertable: false,
        error: message,
        completedAt: Date.now(),
      })
      events.publish(taskId, { type: "failed", message })
    } finally {
      controllers.delete(taskId)
    }
  }

  const queue = (taskId: string) => {
    schedule(async () => {
      const promise = execute(taskId)
      running.set(taskId, promise)
      try { await promise } finally { running.delete(taskId) }
    })
  }

  return {
    events,
    create(input: WritingTaskCreate) {
      if (db.countActiveWritingTasksForTab(input.originatingTabId) >= 3) {
        throw new WritingTaskConcurrencyError()
      }
      const task = db.createWritingTask(input)
      queue(task.id)
      return task
    },
    get: (id: string) => db.getWritingTask(id),
    list: (filters?: Parameters<DistillDatabase["listWritingTasks"]>[0]) => db.listWritingTasks(filters),
    updateEditedText(id: string, editedText: string) {
      const task = db.getWritingTask(id)
      if (!task) throw new Error("Writing task not found")
      if (task.status !== "completed") throw new Error("Only completed writing tasks can be edited")
      return db.updateWritingTask(id, { editedText })
    },
    cancel(id: string) {
      const task = db.getWritingTask(id)
      if (!task) throw new Error("Writing task not found")
      if (!activeStatuses.has(task.status)) return task
      controllers.get(id)?.abort()
      const updated = db.updateWritingTask(id, {
        status: "cancelled",
        insertable: false,
        completedAt: Date.now(),
      })
      events.publish(id, { type: "cancelled" })
      return updated
    },
    retry(id: string) {
      const task = db.getWritingTask(id)
      if (!task) throw new Error("Writing task not found")
      if (db.countActiveWritingTasksForTab(task.originatingTabId) >= 3) {
        throw new WritingTaskConcurrencyError()
      }
      const retried = db.retryWritingTask(id)
      queue(id)
      return retried
    },
    delete(id: string) {
      controllers.get(id)?.abort()
      return db.deleteWritingTask(id)
    },
    async stop() {
      for (const controller of controllers.values()) controller.abort()
      await Promise.allSettled(running.values())
    },
  }
}

export type WritingTaskService = ReturnType<typeof createWritingTaskService>
