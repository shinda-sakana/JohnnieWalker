import { afterEach, beforeEach, describe, expect, it } from "vitest"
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
