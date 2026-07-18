import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createHash } from "node:crypto"
import { createDatabase, type DistillDatabase } from "./index"

describe("DistillDatabase", () => {
  let db: DistillDatabase
  beforeEach(() => {
    db = createDatabase(":memory:")
  })
  afterEach(() => db.close())

  it("stores cards and mutually exclusive preference feedback", () => {
    const job = db.createJob({
      title: "Page",
      url: "https://example.com",
      content: "A sufficiently long readable page body.",
    })
    const [card] = db.completeJob(job.id, [
      { title: "Idea", summary: "Summary", keyPoints: ["Point"], tags: [] },
    ])
    db.updateFeedback(card.id, { preference: "like" })
    db.updateFeedback(card.id, { preference: "dislike", favorite: true })
    expect(db.listCards()[0]).toMatchObject({ preference: "dislike", favorite: true })
    expect(db.getFeedbackSince(0).map(item => item.signal)).toEqual(["like", "dislike", "favorite"])
  })

  it("creates default settings and versioned skills", () => {
    expect(db.getSettings()).toEqual({ autoReviewEnabled: true, reviewIntervalMinutes: 60 })
    const skill = db.createSkill("Interests", "Prefer systems topics", true, "manual")
    db.addSkillVersion(skill.id, "Prefer databases", "review")
    expect(db.listSkills()[0].versions).toHaveLength(2)
  })

  it("versions domain skill file snapshots and skips identical content", () => {
    const first = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "databases",
      name: "Databases",
      summary: "Storage knowledge",
      files: { "SKILL.md": "# Databases\n" },
      sourceUrl: "https://example.com/a",
      changeSummary: "created",
    })
    const unchanged = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "databases",
      name: "Databases",
      summary: "Storage knowledge",
      files: { "SKILL.md": "# Databases\n" },
      sourceUrl: "https://example.com/b",
      changeSummary: "same",
    })
    const second = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "databases",
      name: "Databases",
      summary: "Storage knowledge",
      files: { "SKILL.md": "# Databases\n\nNew fact.\n" },
      sourceUrl: "https://example.com/b",
      changeSummary: "updated",
    })
    expect(first.changed).toBe(true)
    expect(unchanged.changed).toBe(false)
    expect(second.version?.parentVersionId).toBe(first.version?.id)
    expect(db.getDomainSkill("example.com", "databases")?.versions).toHaveLength(2)
  })

  it("restores a historical snapshot as a new version", () => {
    const first = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "topic",
      name: "Topic",
      summary: "Topic",
      files: { "SKILL.md": "# One\n" },
      sourceUrl: "https://example.com/1",
      changeSummary: "one",
    })
    db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "topic",
      name: "Topic",
      summary: "Topic",
      files: { "SKILL.md": "# Two\n" },
      sourceUrl: "https://example.com/2",
      changeSummary: "two",
    })
    db.restoreDomainSkillVersion(first.skill.id, first.version!.id)
    const skill = db.getDomainSkill("example.com", "topic")!
    expect(skill.currentVersion.files["SKILL.md"]).toBe("# One\n")
    expect(skill.versions).toHaveLength(3)
  })
})

describe("document snapshot sessions", () => {
  it("persists idempotent chunks, finalizes an immutable snapshot, and records session events", () => {
    const db = createDatabase(":memory:")
    const payload = Buffer.from(
      JSON.stringify({
        title: "Page",
        url: "https://example.com",
        metadata: {},
        root: { tag: "body", text: "Content" },
      }),
    )
    const upload = db.createDocumentSnapshotUpload({
      title: "Page",
      url: "https://example.com",
      expectedSize: payload.length,
      chunkSize: 32,
    })
    const chunks = Array.from({ length: Math.ceil(payload.length / 32) }, (_, index) =>
      payload.subarray(index * 32, (index + 1) * 32),
    )
    chunks.forEach((chunk, index) => {
      db.putDocumentSnapshotChunk(upload.snapshotId, index, chunk)
      db.putDocumentSnapshotChunk(upload.snapshotId, index, chunk)
    })
    expect(() =>
      db.putDocumentSnapshotChunk(upload.snapshotId, 0, Buffer.from("different")),
    ).toThrow("conflicts")

    const snapshot = db.finalizeDocumentSnapshot(
      upload.snapshotId,
      chunks.length,
      createHash("sha256").update(payload).digest("hex"),
    )
    expect(snapshot.document).toEqual(JSON.parse(payload.toString("utf8")))
    expect(() =>
      db.putDocumentSnapshotChunk(upload.snapshotId, chunks.length, Buffer.from("late")),
    ).toThrow("not uploading")

    const session = db.createDocumentReadSession(upload.snapshotId)
    db.updateDocumentReadSession(session.id, {
      status: "reading",
      phase: "Reading comments",
      toolCalls: 1,
    })
    db.addDocumentReadEvent(session.id, {
      type: "list_children",
      input: { nodeId: "comments" },
      outputSummary: "30 comments",
      nodeIds: ["comment-1"],
      characters: 500,
    })
    expect(db.getDocumentReadSession(session.id)).toMatchObject({
      status: "reading",
      phase: "Reading comments",
      toolCalls: 1,
    })
    expect(db.listDocumentReadEvents(session.id)[0]).toMatchObject({
      type: "list_children",
      characters: 500,
    })
    db.addDocumentAgentMessage(session.id, {
      stepIndex: 0,
      role: "assistant",
      kind: "tool-call",
      content: { input: { nodeId: "comments" } },
      toolName: "list_children",
      toolCallId: "call-1",
    })
    db.addDocumentAgentMessage(session.id, {
      stepIndex: 0,
      role: "tool",
      kind: "tool-result",
      content: { text: "x".repeat(300_000) },
      toolName: "list_children",
      toolCallId: "call-1",
    })
    const messages = db.listDocumentAgentMessages(session.id)
    expect(messages.map(message => message.kind)).toEqual(["tool-call", "tool-result"])
    expect(messages[0]).toMatchObject({
      stepIndex: 0,
      role: "assistant",
      toolName: "list_children",
      toolCallId: "call-1",
    })
    expect(messages[1].content).toMatchObject({ truncated: true, originalCharacters: 300_011 })
    expect(db.createDocumentReadSession(upload.snapshotId).id).not.toBe(session.id)
    db.close()
  })
})
