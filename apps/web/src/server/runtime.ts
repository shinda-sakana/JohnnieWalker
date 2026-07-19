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
import type { CardSnapshot } from "./card-stream"

const globalRuntime = globalThis as typeof globalThis & {
  __browserDistill?: ReturnType<typeof makeRuntime>
  __browserDistillTimer?: NodeJS.Timeout
}
config({ path: resolve(process.cwd(), "../../.env"), quiet: true })
function makeRuntime() {
  const path = process.env.DATABASE_PATH ?? resolve(process.cwd(), "data/browser-distill.db")
  mkdirSync(dirname(path), { recursive: true })
  const db = createDatabase(path)
  const model = createDeepSeekGateway()
  if (!model.reconcile) throw new Error("The configured model does not support card reconciliation")
  const cardEvents = createCardEventHub()
  const cardWorker = createCardWorker({
    db,
    model: { embedMany: model.embedMany, reconcile: model.reconcile },
    embeddingModel: process.env.DEEPSEEK_EMBEDDING_MODEL?.trim() || "deepseek-embedding",
    onPublished: cardEvents.publish,
  })
  const notifySkillCommitted = () => {
    cardEvents.publish()
    cardWorker.wake()
  }
  const services = createServices(db, model, { onSkillCommitted: notifySkillCommitted })
  const sessionEvents = createSessionEventHub()
  const documentSessions = createDocumentSessionService(db, {
    distill: page => services.distillPage(page),
    publish: sessionId => sessionEvents.publish(sessionId),
  })
  const queued = new Set(db.listKnowledgeSkillQueue().map(item => item.skillId))
  for (const skill of db.listDomainSkills()) {
    if (
      !queued.has(skill.id) &&
      !db.knowledgeRetriever.hasSkillVersion(skill.id, skill.currentVersionId)
    )
      db.enqueueKnowledgeSkillChange(skill.id, skill.currentVersionId, "upsert")
  }
  cardWorker.wake()
  const getCardSnapshot = (): CardSnapshot => {
    const queue = db.listKnowledgeSkillQueue()
    const current = queue.find(item => item.status === "processing") ?? null
    const skill = current ? db.getDomainSkillById(current.skillId) : undefined
    return {
      revision: cardEvents.revision,
      queue: {
        total: queue.length,
        pending: queue.filter(item => item.status === "pending").length,
        processing: queue.filter(item => item.status === "processing").length,
        retryWait: queue.filter(item => item.status === "retry_wait").length,
      },
      currentSkill: current ? { id: current.skillId, name: skill?.name ?? current.skillId } : null,
      retryCount: current?.attempts ?? Math.max(0, ...queue.map(item => item.attempts)),
    }
  }
  return {
    db,
    services,
    documentSessions,
    sessionEvents,
    cardEvents,
    cardWorker,
    getCardSnapshot,
    notifySkillCommitted,
  }
}
export function runtime() {
  return (globalRuntime.__browserDistill ??= makeRuntime())
}

export async function resetRuntime() {
  const current = globalRuntime.__browserDistill
  if (!current) return
  delete globalRuntime.__browserDistill
  await current.cardWorker.stop()
  current.db.close()
}
export function startScheduler() {
  if (globalRuntime.__browserDistillTimer) return
  globalRuntime.__browserDistillTimer = setInterval(async () => {
    const { db, services } = runtime()
    const settings = db.getSettings()
    if (!settings.autoReviewEnabled) return
    const last = db.listReviews()[0] as any
    const due = !last || Date.now() - last.created_at >= settings.reviewIntervalMinutes * 60_000
    if (due) await services.runReview("scheduled").catch(console.error)
  }, 30_000)
  globalRuntime.__browserDistillTimer.unref()
}
