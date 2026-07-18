import { createHash } from "node:crypto"
import { createDatabase } from "@browser-distill/db"
import type { DistillationContext } from "@browser-distill/document-reader"
import { createDocumentSessionService } from "../src/server/document-sessions"

async function main() {
  const db = createDatabase(":memory:")
  const capture = {
    title: "Progressive reader smoke",
    url: "https://example.com/progressive-reader",
    metadata: { fixture: true },
    root: {
      tag: "body",
      children: [
        {
          tag: "article",
          children: [
            { tag: "h1", text: "Stable snapshot" },
            { tag: "p", text: "Article evidence" },
          ],
        },
        {
          tag: "open-note",
          boundary: { kind: "shadow" as const, mode: "open" as const },
          children: [{ tag: "p", text: "Open shadow evidence" }],
        },
        {
          tag: "closed-note",
          boundary: { kind: "shadow" as const, mode: "closed-captured" as const },
          children: [{ tag: "p", text: "Closed shadow evidence" }],
        },
      ],
    },
  }
  const bytes = Buffer.from(JSON.stringify(capture))
  const service = createDocumentSessionService(db, {
    explore: async (snapshot, options): Promise<DistillationContext> => {
      options.onEvent?.({
        type: "read_region",
        input: { role: "article" },
        outputSummary: "Read article and shadow roots",
        nodeIds: [snapshot.root.id],
        characters: snapshot.stats.textChars,
      })
      return {
        title: snapshot.title,
        url: snapshot.url,
        classification: snapshot.classification!,
        evidence: [
          {
            nodeId: snapshot.root.id,
            role: "article",
            content: "Article evidence\nOpen shadow evidence\nClosed shadow evidence",
          },
        ],
        inaccessible: [],
      }
    },
    distill: async page => ({
      cards: [{ title: "Smoke", content: page.content }],
      domain: "example.com",
      domainSkillChanges: [],
    }),
  })
  const upload = service.createUpload({
    title: capture.title,
    url: capture.url,
    expectedSize: bytes.length,
    chunkSize: bytes.length,
  })
  service.putChunk(upload.snapshotId, 0, bytes)
  const queued = service.completeUpload(upload.snapshotId, {
    chunks: 1,
    hash: createHash("sha256").update(bytes).digest("hex"),
  })
  await service.waitForIdle()
  const session = service.getSession(queued.sessionId)
  if (session?.status !== "succeeded" || session.toolCalls !== 1 || session.characters < 1)
    throw new Error(`Progressive reader smoke failed: ${JSON.stringify(session)}`)
  console.log(
    `Progressive reader smoke passed: ${session.toolCalls} exploration event, ${session.characters} characters.`,
  )
  db.close()
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
