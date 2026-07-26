import { randomUUID } from "node:crypto"
import type { DistillDatabase } from "@browser-distill/db"
import {
  buildSnapshot,
  captureDocumentSchema,
  classifyPage,
  type DistillationContext,
  type SnapshotTree,
} from "@browser-distill/document-reader"
import {
  runDocumentAgent,
  type DocumentAgentEvent,
  type DocumentAgentMessage,
} from "./document-agent"

type DistillResult = { domain: string; domainSkillChanges: unknown[] }

function selectedPreferenceSkillIds(value: unknown) {
  if (!Array.isArray(value)) return []
  return [
    ...new Set(
      value
        .filter((id): id is string => typeof id === "string")
        .map(id => id.trim())
        .filter(id => id.length > 0 && id.length <= 200)
        .slice(0, 50),
    ),
  ]
}

export type ExplorationNodeIndexItem = {
  id: string
  parentId?: string
  tag: string
  role?: string
  label?: string
  summary: string
  childCount: number
}

export function buildExplorationNodeIndex(snapshot: SnapshotTree): ExplorationNodeIndexItem[] {
  const result: ExplorationNodeIndexItem[] = []
  const visit = (node: SnapshotTree["root"], parentId?: string) => {
    const text = [node.label, node.text].filter(Boolean).join(" ").replace(/\s+/g, " ").trim()
    result.push({
      id: node.id,
      parentId,
      tag: node.tag,
      ...(node.role ? { role: node.role } : {}),
      ...(node.label ? { label: node.label } : {}),
      summary: text.length > 120 ? `${text.slice(0, 119)}…` : text,
      childCount: node.children.length,
    })
    node.children.forEach(child => visit(child, node.id))
  }
  visit(snapshot.root)
  return result
}

export function createDocumentSessionService(
  db: DistillDatabase,
  dependencies: {
    explore?: (
      snapshot: SnapshotTree,
      options: {
        cursorSecret: string
        onEvent?: (event: DocumentAgentEvent) => void
        onMessage?: (message: DocumentAgentMessage) => void
        distillRequirement?: string
      },
    ) => Promise<DistillationContext>
    distill: (page: {
      title: string
      url: string
      content: string
      description?: string
      distillRequirement?: string
      selectedPreferenceSkillIds?: string[]
      classification?: { kind: string; family: string; confidence: number }
    }) => Promise<DistillResult>
    schedule?: (work: () => void) => void
    cursorSecret?: string
    publish?: (sessionId: string) => void
  },
) {
  const explore = dependencies.explore ?? runDocumentAgent
  const schedule = dependencies.schedule ?? (work => setImmediate(work))
  const cursorSecret =
    dependencies.cursorSecret ??
    process.env.DOCUMENT_CURSOR_SECRET ??
    "browser-distill-local-cursors"
  const pending = new Set<Promise<void>>()
  const publish = (sessionId: string) => {
    try {
      dependencies.publish?.(sessionId)
    } catch (error) {
      console.error("Failed to publish document session update", error)
    }
  }
  const persistMessage = (sessionId: string, message: DocumentAgentMessage) => {
    try {
      db.addDocumentAgentMessage(sessionId, message)
      publish(sessionId)
    } catch (error) {
      console.error("Failed to persist document Agent message", error)
    }
  }

  const run = async (sessionId: string) => {
    try {
      const session = db.updateDocumentReadSession(sessionId, {
        status: "reading",
        phase: "Analyzing structure",
      })
      publish(sessionId)
      const stored = db.getDocumentSnapshot(session.snapshotId)
      if (!stored) throw new Error("Document snapshot not found")
      const capture = captureDocumentSchema.parse(stored.document)
      const requirementValue = capture.metadata.userDistillRequirement
      const preferenceSkillIds = selectedPreferenceSkillIds(
        capture.metadata.selectedPreferenceSkillIds,
      )
      const distillRequirement =
        typeof requirementValue === "string" && requirementValue.trim()
          ? requirementValue.trim()
          : undefined
      if (distillRequirement && distillRequirement.length > 2_000)
        throw new Error("Distillation requirement exceeds 2000 characters")
      const snapshot = buildSnapshot(capture)
      snapshot.classification = classifyPage(snapshot)
      const context = await explore(snapshot, {
        cursorSecret,
        distillRequirement,
        onEvent: event => {
          db.addDocumentReadEvent(sessionId, event)
          const current = db.getDocumentReadSession(sessionId)!
          db.updateDocumentReadSession(sessionId, {
            phase:
              event.type === "finish_reading"
                ? "Finalizing evidence"
                : event.type.replace(/_/g, " "),
            toolCalls: current.toolCalls + 1,
            characters: current.characters + event.characters,
          })
          publish(sessionId)
        },
        onMessage: message => persistMessage(sessionId, message),
      })
      db.updateDocumentReadSession(sessionId, {
        status: "distilling",
        phase: "Distilling knowledge",
        finalContext: context,
      })
      publish(sessionId)
      const content = context.evidence
        .map(
          item =>
            `<evidence node-id="${item.nodeId}" role="${item.role ?? "content"}">\n${item.content}\n</evidence>`,
        )
        .join("\n\n")
      const result = await dependencies.distill({
        title: context.title,
        url: context.url,
        description: `Snapshot classification: ${context.classification.kind}`,
        content,
        distillRequirement,
        selectedPreferenceSkillIds: preferenceSkillIds,
        classification: {
          kind: context.classification.kind,
          family: context.classification.family,
          confidence: context.classification.confidence,
        },
      })
      db.updateDocumentReadSession(sessionId, {
        status: "succeeded",
        phase: "Completed",
        result,
      })
      publish(sessionId)
      persistMessage(sessionId, {
        stepIndex: Number.MAX_SAFE_INTEGER,
        role: "assistant",
        kind: "completion",
        content: { finalContext: context, result },
      })
    } catch (error) {
      const current = db.getDocumentReadSession(sessionId)
      const message = error instanceof Error ? error.message : "Unknown document session error"
      const logId = `LOG-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`
      persistMessage(sessionId, {
        stepIndex: Number.MAX_SAFE_INTEGER,
        role: "assistant",
        kind: "error",
        content: { message, logId },
      })
      db.updateDocumentReadSession(sessionId, {
        status: "failed",
        phase: current?.status === "distilling" ? "Distillation failed" : "Reading failed",
        error: message,
      })
      publish(sessionId)
    }
  }

  const queue = (sessionId: string) => {
    let task: Promise<void>
    task = new Promise<void>(resolve => {
      schedule(() => void run(sessionId).finally(() => resolve()))
    }).finally(() => {
      pending.delete(task)
    })
    pending.add(task)
  }

  const sessionDetail = (id: string, includeSnapshotNodes: boolean) => {
    const session = db.getDocumentReadSession(id)
    if (!session) return undefined
    const metadata = db.getDocumentSnapshotMetadata(session.snapshotId)
    const stored = db.getDocumentSnapshot(session.snapshotId)
    const requirementValue = stored?.document?.metadata?.userDistillRequirement
    const preferenceSkillIds = selectedPreferenceSkillIds(
      stored?.document?.metadata?.selectedPreferenceSkillIds,
    )
    const snapshot = metadata
      ? {
          ...metadata,
          domain: new URL(metadata.url).hostname,
          distillRequirement: typeof requirementValue === "string" ? requirementValue : undefined,
          selectedPreferenceSkillIds: preferenceSkillIds,
        }
      : undefined
    const base = {
      session,
      snapshot,
      messages: db.listDocumentAgentMessages(id),
      events: db.listDocumentReadEvents(id),
      finalContext: session.finalContext,
      result: session.result,
    }
    if (!includeSnapshotNodes) return base
    const replaySnapshot = stored
      ? buildSnapshot(captureDocumentSchema.parse(stored.document))
      : undefined
    return {
      ...base,
      snapshotNodes: replaySnapshot ? buildExplorationNodeIndex(replaySnapshot) : [],
    }
  }

  return {
    createUpload(input: { title: string; url: string; expectedSize: number; chunkSize?: number }) {
      return db.createDocumentSnapshotUpload(input)
    },
    putChunk(snapshotId: string, index: number, bytes: Uint8Array) {
      return db.putDocumentSnapshotChunk(snapshotId, index, bytes)
    },
    completeUpload(snapshotId: string, input: { chunks: number; hash: string }) {
      db.finalizeDocumentSnapshot(snapshotId, input.chunks, input.hash)
      const session = db.createDocumentReadSession(snapshotId)
      publish(session.id)
      queue(session.id)
      return { snapshotId, sessionId: session.id }
    },
    rerun(sessionId: string) {
      const previous = db.getDocumentReadSession(sessionId)
      if (!previous) throw new Error("Document read session not found")
      const session = db.createDocumentReadSession(previous.snapshotId)
      publish(session.id)
      queue(session.id)
      return { snapshotId: previous.snapshotId, sessionId: session.id }
    },
    getSession(id: string) {
      return db.getDocumentReadSession(id)
    },
    listSessions(filters: { status?: string; domain?: string } = {}) {
      return db
        .listDocumentReadSessions()
        .map(session => {
          const metadata = db.getDocumentSnapshotMetadata(session.snapshotId)
          const domain = metadata ? new URL(metadata.url).hostname : ""
          return {
            ...session,
            snapshot: metadata ? { ...metadata, domain } : undefined,
          }
        })
        .filter(
          session =>
            (!filters.status || session.status === filters.status) &&
            (!filters.domain || session.snapshot?.domain === filters.domain),
        )
    },
    getSessionDetail(id: string) {
      const detail = sessionDetail(id, true)
      if (!detail) return undefined
      const snapshotNodes = "snapshotNodes" in detail ? detail.snapshotNodes : []
      return { ...detail, snapshotNodes }
    },
    getSessionLiveDetail(id: string) {
      return sessionDetail(id, false)
    },
    events(id: string) {
      return db.listDocumentReadEvents(id)
    },
    async waitForIdle() {
      while (pending.size) await Promise.all([...pending])
    },
  }
}

export type DocumentSessionService = ReturnType<typeof createDocumentSessionService>
