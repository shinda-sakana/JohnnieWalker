import { afterEach, describe, expect, it, vi } from "vitest"
import { createDatabase } from "@browser-distill/db"

const { materialize, runtime } = vi.hoisted(() => ({
  materialize: vi.fn(),
  runtime: vi.fn(),
}))
vi.mock("@/server/runtime", () => ({ runtime }))
vi.mock("@/server/skill-documents", () => ({
  createLineDiff: vi.fn(),
  expandReferences: vi.fn(),
  materializeSkill: materialize,
}))

import { POST } from "./route"

describe("domain skill restore route", () => {
  const databases: ReturnType<typeof createDatabase>[] = []
  afterEach(() => {
    databases.splice(0).forEach(db => db.close())
    vi.clearAllMocks()
  })

  it("keeps a committed restore successful when materialization fails", async () => {
    const db = createDatabase(":memory:")
    databases.push(db)
    const first = db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "topic",
      name: "Topic",
      summary: "Topic",
      files: { "SKILL.md": "# One\n" },
      sourceUrl: "https://example.com/one",
      changeSummary: "one",
    })
    db.applyDomainSkillVersion({
      domain: "example.com",
      slug: "topic",
      name: "Topic",
      summary: "Topic",
      files: { "SKILL.md": "# Two\n" },
      sourceUrl: "https://example.com/two",
      changeSummary: "two",
    })
    const notifySkillCommitted = vi.fn()
    runtime.mockReturnValue({ db, notifySkillCommitted })
    materialize.mockRejectedValue(new Error("disk unavailable"))
    const report = vi.spyOn(console, "error").mockImplementation(() => undefined)

    const response = await POST(
      new Request("https://example.com/api/domain-skills/id", {
        method: "POST",
        body: JSON.stringify({ versionId: first.version!.id }),
      }),
      { params: Promise.resolve({ id: first.skill.id }) },
    )

    expect(response.status).toBe(200)
    expect(db.getDomainSkillById(first.skill.id)?.currentVersion.files["SKILL.md"]).toBe("# One\n")
    expect(db.listKnowledgeSkillQueue()[0]).toMatchObject({
      skillId: first.skill.id,
      operation: "upsert",
      generation: 3,
    })
    expect(notifySkillCommitted).toHaveBeenCalledOnce()
    expect(report).toHaveBeenCalledWith(
      "Failed to materialize committed domain skill restore",
      expect.any(Error),
    )
    report.mockRestore()
  })
})
