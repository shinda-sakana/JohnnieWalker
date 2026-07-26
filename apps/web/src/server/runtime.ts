import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { config } from "dotenv"
import { createDatabase } from "@browser-distill/db"
import { createDeepSeekGateway } from "./model"
import { createServices } from "./services"
import { createDocumentSessionService } from "./document-sessions"
import { createSessionEventHub } from "./session-events"
import { createCardEventHub } from "./card-events"
import { createCardWorker } from "./card-worker"
import { createCardSnapshotProvider } from "./card-stream"
import { createCompletionService } from "./completion-service"
import { createCompletionStreamService } from "./completion-stream-service"
import { createCompletionContextService } from "./completion-context-service"
import { createCompletionDiagnosticSink } from "./completion-diagnostics"
import { createWritingModel } from "./writing-model"
import { createWritingTaskService } from "./writing-task-service"

const globalRuntime = globalThis as typeof globalThis & {
  __browserDistill?: ReturnType<typeof makeRuntime>
  __browserDistillTimer?: NodeJS.Timeout
  __browserDistillShutdown?: Promise<void>
  __browserDistillCardEvents?: ReturnType<typeof createCardEventHub>
}
config({ path: resolve(process.cwd(), "../../.env"), quiet: true })
function makeRuntime() {
  const path = process.env.DATABASE_PATH ?? resolve(process.cwd(), "data/browser-distill.db")
  mkdirSync(dirname(path), { recursive: true })
  const db = createDatabase(path)
  const model = createDeepSeekGateway()
  const completionDiagnostic = createCompletionDiagnosticSink()
  if (!model.reconcile) throw new Error("The configured model does not support card reconciliation")
  const embeddingModel = model.embeddingModel
  const cardEvents = (globalRuntime.__browserDistillCardEvents ??= createCardEventHub())
  const cardWorker = createCardWorker({
    db,
    model: {
      embedMany: model.embedMany,
      retrievalTerms: model.retrievalTerms,
      reconcile: model.reconcile,
    },
    embeddingModel,
    onPublished: cardEvents.publish,
  })
  const notifySkillCommitted = () => {
    cardEvents.publish()
    cardWorker.wake()
  }
  const services = createServices(db, model, { onSkillCommitted: notifySkillCommitted })
  const completions = createCompletionService({ db, model })
  const completionContext = createCompletionContextService({ db, model, diagnostic: completionDiagnostic })
  const completionStreams = createCompletionStreamService({ model, context: completionContext, diagnostic: completionDiagnostic })
  db.failInterruptedWritingTasks()
  const writingTasks = createWritingTaskService({ db, model: createWritingModel() })
  const sessionEvents = createSessionEventHub()
  const documentSessions = createDocumentSessionService(db, {
    distill: page => services.distillPage(page),
    publish: sessionId => sessionEvents.publish(sessionId),
  })
  const queued = new Set(db.listKnowledgeSkillQueue().map(item => item.skillId))
  for (const skill of db.listDomainSkills()) {
    if (
      embeddingModel &&
      !queued.has(skill.id) &&
      !db.knowledgeRetriever.hasCompleteSkillIndex(skill.currentVersion, embeddingModel)
    )
      db.enqueueKnowledgeSkillChange(skill.id, skill.currentVersionId, "upsert")
  }
  cardWorker.wake()
  const getCardSnapshot = createCardSnapshotProvider(db, () => cardEvents.revision)
  return {
    db,
    services,
    completions,
    completionStreams,
    completionContext,
    writingTasks,
    documentSessions,
    sessionEvents,
    cardEvents,
    cardWorker,
    getCardSnapshot,
    notifySkillCommitted,
  }
}
export function runtime() {
  if (globalRuntime.__browserDistillShutdown)
    throw new Error("Browser Distill runtime is shutting down")
  return (globalRuntime.__browserDistill ??= makeRuntime())
}

export function resetRuntime() {
  if (globalRuntime.__browserDistillShutdown) return globalRuntime.__browserDistillShutdown
  const current = globalRuntime.__browserDistill
  if (!current) return Promise.resolve()
  const shutdown = (async () => {
    try {
      await current.writingTasks.stop()
      await current.cardWorker.stop()
    } finally {
      try {
        current.db.close()
      } finally {
        delete globalRuntime.__browserDistill
        delete globalRuntime.__browserDistillShutdown
      }
    }
  })()
  globalRuntime.__browserDistillShutdown = shutdown
  return shutdown
}
export function startScheduler() {
  if (globalRuntime.__browserDistillTimer) return
  globalRuntime.__browserDistillTimer = setInterval(runSchedulerTick, 30_000)
  globalRuntime.__browserDistillTimer.unref()
}

export async function runSchedulerTick() {
  try {
    const { db, services } = runtime()
    const settings = db.getSettings()
    if (!settings.autoReviewEnabled) return
    const last = db.listReviews()[0] as any
    const due = !last || Date.now() - last.created_at >= settings.reviewIntervalMinutes * 60_000
    if (due) await services.runReview("scheduled").catch(console.error)
  } catch (error) {
    if (globalRuntime.__browserDistillShutdown) return
    console.error("Scheduled review tick failed", error)
  }
}
