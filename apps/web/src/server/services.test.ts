import { afterEach, describe, expect, it } from "vitest"
import { createDatabase } from "@browser-distill/db"
import { createServices, type ModelGateway } from "./services"

const model: ModelGateway = {
  async distill() { return { cards: [{ title: "Test card", summary: "Useful summary", keyPoints: ["Key point"], tags: ["test"] }] } },
  async review() { return { skillName: "Personal interests", content: "Prefer practical testing details", rationale: "User liked testing" } }
}

describe("business services", () => {
  const databases: ReturnType<typeof createDatabase>[] = []
  afterEach(() => databases.splice(0).forEach(db => db.close()))
  const setup = () => { const db=createDatabase(":memory:"); databases.push(db); return { db, services:createServices(db,model) } }

  it("distills and persists cards", async () => {
    const { db, services }=setup()
    const cards=await services.distillPage({title:"Page",url:"https://example.com",content:"A sufficiently long readable page body."})
    expect(cards[0].title).toBe("Test card")
    expect(db.listCards()).toHaveLength(1)
  })

  it("skips review without feedback and versions a skill after feedback", async () => {
    const { db, services }=setup()
    expect((await services.runReview("manual")).status).toBe("skipped")
    const [card]=await services.distillPage({title:"Page",url:"https://example.com",content:"A sufficiently long readable page body."})
    db.updateFeedback(card.id,{preference:"like"})
    expect((await services.runReview("manual")).status).toBe("succeeded")
    expect(db.listSkills()[0].versions[0].content).toContain("testing")
  })
})
