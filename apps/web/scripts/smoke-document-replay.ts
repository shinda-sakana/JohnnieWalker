import assert from "node:assert/strict"
import { resolve } from "node:path"
import { createDatabase } from "@browser-distill/db"
import { buildSnapshot, captureDocumentSchema } from "@browser-distill/document-reader"
import {
  buildExplorationReplay,
  explorationStateAt,
} from "../src/app/read-sessions/exploration-tree"
import { buildExplorationNodeIndex } from "../src/server/document-sessions"

const databasePath = process.env.DATABASE_PATH ?? resolve(process.cwd(), "data/browser-distill.db")
const db = createDatabase(databasePath)

try {
  const candidates = db
    .listDocumentReadSessions()
    .map(session => ({ session, events: db.listDocumentReadEvents(session.id) }))
    .filter(candidate => candidate.events.length > 0)
  assert(candidates.length > 0, "The database has no document replay with access events")

  const picked = candidates[Math.floor(Math.random() * candidates.length)]
  const stored = db.getDocumentSnapshot(picked.session.snapshotId)
  assert(stored, `Snapshot ${picked.session.snapshotId} is missing`)
  const snapshot = buildSnapshot(captureDocumentSchema.parse(stored.document))
  const nodes = buildExplorationNodeIndex(snapshot)
  const replay = buildExplorationReplay(nodes, picked.events)
  const finalState = explorationStateAt(replay, replay.steps.length)
  const unknown = finalState.nodes.filter(node => node.tag === "unknown" || node.tag === "node")

  assert.equal(nodes[0]?.tag, snapshot.root.tag, "Replay root must be the snapshot DOM root")
  assert.equal(unknown.length, 0, `Replay produced unknown nodes: ${unknown.map(node => node.id)}`)
  assert(
    finalState.nodes.every(node => {
      const indexed = nodes.find(candidate => candidate.id === node.id)
      return indexed?.parentId === node.parentId && indexed?.tag === node.tag
    }),
    "Replay changed snapshot DOM parentage or tag names",
  )

  console.log(
    JSON.stringify({
      sessionId: picked.session.id,
      snapshotId: picked.session.snapshotId,
      snapshotNodes: nodes.length,
      events: picked.events.length,
      visibleNodes: finalState.nodes.length,
      unknownNodes: unknown.length,
      rootTag: nodes[0].tag,
    }),
  )
} finally {
  db.close()
}
