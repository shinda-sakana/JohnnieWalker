import { createHash } from "node:crypto"
import { afterEach, describe, expect, it, vi } from "vitest"
import { createDatabase } from "@browser-distill/db"
import { createDocumentSessionService } from "./document-sessions"

describe("document session orchestration", () => {
  const databases: ReturnType<typeof createDatabase>[] = []
  afterEach(() => databases.splice(0).forEach(db => db.close()))

  it("finalizes an upload, explores asynchronously, and persists the distillation result", async () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    const capture = {
      title: "Page",
      url: "https://example.com/page",
      metadata: { userDistillRequirement: "重点关注数据库迁移风险" },
      root: {
        tag: "body",
        children: [{ tag: "main", text: "Enough source evidence for distillation" }],
      },
    }
    ;(capture.metadata as Record<string, unknown>).selectedPreferenceSkillIds = [
      "skill-2",
      "skill-1",
      "skill-2",
      42,
    ]
    const bytes = Buffer.from(JSON.stringify(capture))
    const explore = vi.fn(async (snapshot, options) => {
      expect(options.distillRequirement).toBe("重点关注数据库迁移风险")
      options.onMessage?.({
        stepIndex: -1,
        role: "user",
        kind: "prompt",
        content: { text: "Explore the snapshot" },
      })
      options.onMessage?.({
        stepIndex: 0,
        role: "assistant",
        kind: "tool-call",
        content: { input: { nodeId: snapshot.root.children[0].id } },
        toolName: "read_content",
        toolCallId: "call-1",
      })
      options.onEvent?.({
        type: "read_content",
        input: { nodeId: snapshot.root.children[0].id },
        outputSummary: "read main",
        nodeIds: [snapshot.root.children[0].id],
        characters: 40,
      })
      return {
        title: snapshot.title,
        url: snapshot.url,
        classification: snapshot.classification!,
        evidence: [
          {
            nodeId: snapshot.root.children[0].id,
            role: "main",
            content: "Enough source evidence for distillation",
          },
        ],
        inaccessible: [],
      }
    })
    const distill = vi.fn(async () => ({
      domain: "example.com",
      domainSkillChanges: [],
      preferenceReview: { status: "failed", error: "preference unavailable" },
    }))
    const publish = vi.fn()
    const sessions = createDocumentSessionService(db, { explore, distill, publish })
    const upload = sessions.createUpload({
      title: capture.title,
      url: capture.url,
      expectedSize: bytes.length,
      chunkSize: bytes.length,
    })
    sessions.putChunk(upload.snapshotId, 0, bytes)
    const started = sessions.completeUpload(upload.snapshotId, {
      chunks: 1,
      hash: createHash("sha256").update(bytes).digest("hex"),
    })
    expect(started.sessionId).toBeTruthy()

    await sessions.waitForIdle()
    const completed = sessions.getSession(started.sessionId)
    expect(completed).toMatchObject({ status: "succeeded", phase: "Completed", toolCalls: 1 })
    expect(completed?.result).toMatchObject({ domain: "example.com" })
    expect(db.listDocumentAgentMessages(started.sessionId).map(message => message.kind)).toEqual([
      "prompt",
      "tool-call",
      "completion",
    ])
    expect(explore).toHaveBeenCalledOnce()
    expect(distill).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringContaining("Enough source evidence"),
        distillRequirement: "重点关注数据库迁移风险",
        classification: expect.objectContaining({
          kind: expect.any(String),
          family: expect.any(String),
          confidence: expect.any(Number),
        }),
        selectedPreferenceSkillIds: ["skill-2", "skill-1"],
      }),
    )
    expect(sessions.getSessionDetail(started.sessionId)).toMatchObject({
      snapshot: {
        title: "Page",
        url: "https://example.com/page",
        domain: "example.com",
        selectedPreferenceSkillIds: ["skill-2", "skill-1"],
        distillRequirement: "重点关注数据库迁移风险",
      },
      session: { status: "succeeded" },
      messages: expect.arrayContaining([expect.objectContaining({ kind: "completion" })]),
      events: expect.arrayContaining([expect.objectContaining({ type: "read_content" })]),
      result: {
        domain: "example.com",
        preferenceReview: { status: "failed", error: "preference unavailable" },
      },
      snapshotNodes: [
        expect.objectContaining({ tag: "body", parentId: undefined, childCount: 1 }),
        expect.objectContaining({ tag: "main", role: "main", childCount: 0 }),
      ],
    })
    const indexedMain = sessions
      .getSessionDetail(started.sessionId)!
      .snapshotNodes.find(node => node.tag === "main")!
    expect(indexedMain.summary).toBe("Enough source evidence for distillation")
    expect(indexedMain).not.toHaveProperty("text")
    expect(indexedMain).not.toHaveProperty("attributes")
    expect(sessions.getSessionLiveDetail(started.sessionId)).not.toHaveProperty("snapshotNodes")
    expect(sessions.listSessions({ status: "succeeded", domain: "example.com" })).toHaveLength(1)
    expect(sessions.listSessions({ status: "failed" })).toHaveLength(0)
    expect(publish).toHaveBeenCalledWith(started.sessionId)
    expect(publish.mock.calls.length).toBeGreaterThanOrEqual(5)
  })

  it("categorizes background failures without losing the snapshot", async () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    const capture = {
      title: "Page",
      url: "https://example.com",
      metadata: {},
      root: { tag: "body", text: "Content" },
    }
    const bytes = Buffer.from(JSON.stringify(capture))
    const sessions = createDocumentSessionService(db, {
      explore: async () => {
        throw new Error("model unavailable")
      },
      distill: vi.fn(),
    })
    const upload = sessions.createUpload({
      title: "Page",
      url: "https://example.com",
      expectedSize: bytes.length,
    })
    sessions.putChunk(upload.snapshotId, 0, bytes)
    const started = sessions.completeUpload(upload.snapshotId, {
      chunks: 1,
      hash: createHash("sha256").update(bytes).digest("hex"),
    })
    await sessions.waitForIdle()
    expect(sessions.getSession(started.sessionId)).toMatchObject({
      status: "failed",
      phase: "Reading failed",
      error: "model unavailable",
    })
    expect(db.getDocumentSnapshot(upload.snapshotId)?.document).toEqual(capture)
    expect(db.listDocumentAgentMessages(started.sessionId)).toEqual([
      expect.objectContaining({
        kind: "error",
        content: {
          message: "model unavailable",
          logId: expect.stringMatching(/^LOG-[A-Z0-9]{10}$/),
        },
      }),
    ])
  })

  it("does not fail distillation when a live update listener fails", async () => {
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const db = createDatabase(":memory:")
    databases.push(db)
    const capture = {
      title: "Page",
      url: "https://example.com",
      metadata: {},
      root: { tag: "body", text: "Content" },
    }
    const bytes = Buffer.from(JSON.stringify(capture))
    const sessions = createDocumentSessionService(db, {
      explore: async snapshot => ({
        title: snapshot.title,
        url: snapshot.url,
        classification: snapshot.classification!,
        evidence: [{ nodeId: snapshot.root.id, content: "Content" }],
        inaccessible: [],
      }),
      distill: async () => ({ domain: "example.com", domainSkillChanges: [] }),
      publish: () => {
        throw new Error("notification failed")
      },
    })
    const upload = sessions.createUpload({
      title: capture.title,
      url: capture.url,
      expectedSize: bytes.length,
    })
    sessions.putChunk(upload.snapshotId, 0, bytes)
    const started = sessions.completeUpload(upload.snapshotId, {
      chunks: 1,
      hash: createHash("sha256").update(bytes).digest("hex"),
    })
    await sessions.waitForIdle()
    expect(sessions.getSession(started.sessionId)?.status).toBe("succeeded")
    expect(report).toHaveBeenCalled()
    report.mockRestore()
  })
})
