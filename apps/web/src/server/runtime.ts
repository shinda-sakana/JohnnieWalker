import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { config } from "dotenv"
import { createDatabase } from "@browser-distill/db"
import { createDeepSeekGateway } from "./model"
import { createServices } from "./services"
import { createDocumentSessionService } from "./document-sessions"
import { createSessionEventHub } from "./session-events"

const globalRuntime = globalThis as typeof globalThis & {
  __browserDistill?: ReturnType<typeof makeRuntime>
  __browserDistillTimer?: NodeJS.Timeout
}
config({ path: resolve(process.cwd(), "../../.env"), quiet: true })
function makeRuntime() {
  const path = process.env.DATABASE_PATH ?? resolve(process.cwd(), "data/browser-distill.db")
  mkdirSync(dirname(path), { recursive: true })
  const db = createDatabase(path)
  const services = createServices(db, createDeepSeekGateway())
  const sessionEvents = createSessionEventHub()
  const documentSessions = createDocumentSessionService(db, {
    distill: page => services.distillPage(page),
    publish: sessionId => sessionEvents.publish(sessionId),
  })
  return { db, services, documentSessions, sessionEvents }
}
export function runtime() {
  return (globalRuntime.__browserDistill ??= makeRuntime())
}

export function resetRuntime() {
  delete globalRuntime.__browserDistill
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
