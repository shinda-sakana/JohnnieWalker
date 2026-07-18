import { describe, expect, it } from "vitest"
import { classifyPage } from "../classifiers"
import { buildSnapshot } from "../snapshot/build"
import { createDocumentReader } from "./reader"

function largeSnapshot() {
  const snapshot = buildSnapshot({
    title: "Discussion",
    url: "https://example.com/discussion",
    metadata: { jsonLdTypes: ["DiscussionForumPosting"] },
    root: {
      tag: "body",
      children: [
        {
          tag: "main",
          children: [
            { tag: "h1", text: "Question" },
            { tag: "p", text: "Main body content" },
          ],
        },
        {
          tag: "section",
          role: "comments",
          children: Array.from({ length: 6 }, (_, index) => ({
            tag: "article",
            role: "comment",
            text: `Comment ${index} with useful detail`,
          })),
        },
      ],
    },
  })
  snapshot.classification = classifyPage(snapshot)
  return snapshot
}

describe("progressive document reader", () => {
  it("folds large child lists and resumes with a signed cursor", async () => {
    const snapshot = largeSnapshot()
    const reader = createDocumentReader(snapshot, { cursorSecret: "test-secret", childLimit: 2 })
    const comments = snapshot.root.children[1]

    const first = await reader.listChildren(comments.id, 2)
    expect(first.view).toContain("Comment 0")
    expect(first.view).toContain('reason="child-limit"')
    expect(first.omittedCount).toBe(4)

    const second = await reader.listChildren(comments.id, 2, first.cursor)
    expect(second.view).toContain("Comment 2")
    expect(second.view).not.toContain("Comment 0")
  })

  it("rejects tampered and cross-operation cursors", async () => {
    const snapshot = largeSnapshot()
    const reader = createDocumentReader(snapshot, { cursorSecret: "test-secret", childLimit: 2 })
    const comments = snapshot.root.children[1]
    const first = await reader.listChildren(comments.id, 2)

    await expect(reader.listChildren(comments.id, 2, `${first.cursor}x`)).rejects.toThrow(
      "Invalid cursor",
    )
    await expect(reader.readContent(comments.id, 20, first.cursor)).rejects.toThrow(
      "Invalid cursor scope",
    )
  })

  it("searches all snapshot content but finalizes only disclosed nodes", async () => {
    const snapshot = largeSnapshot()
    const reader = createDocumentReader(snapshot, { cursorSecret: "test-secret" })
    const comment = snapshot.root.children[1].children[4]
    const main = snapshot.root.children[0]

    expect(reader.searchSnapshot("useful detail", ["comment"], 3)).toHaveLength(3)
    await expect(reader.finishReading([comment.id], "Need this comment")).rejects.toThrow(
      "not disclosed",
    )

    await reader.readContent(main.id, 1_000)
    const context = await reader.finishReading([main.id], "Main content is sufficient")
    expect(context.evidence[0]).toMatchObject({ nodeId: main.id })
    expect(context.evidence[0].content).toContain("Main body content")
  })

  it("limits the initial outline and exposes omission markers", async () => {
    const snapshot = largeSnapshot()
    const reader = createDocumentReader(snapshot, {
      cursorSecret: "test-secret",
      outlineRegionLimit: 1,
      outlineCharLimit: 500,
    })
    const outline = await reader.getOutline()
    expect(outline).toContain("distill-omitted")
    expect(outline.length).toBeLessThanOrEqual(500)
  })
})
