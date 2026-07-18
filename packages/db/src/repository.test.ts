import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createDatabase, type DistillDatabase } from "./index"

describe("DistillDatabase", () => {
  let db: DistillDatabase
  beforeEach(() => { db = createDatabase(":memory:") })
  afterEach(() => db.close())

  it("stores cards and mutually exclusive preference feedback", () => {
    const job = db.createJob({ title: "Page", url: "https://example.com", content: "A sufficiently long readable page body." })
    const [card] = db.completeJob(job.id, [{ title: "Idea", summary: "Summary", keyPoints: ["Point"], tags: [] }])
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
})
