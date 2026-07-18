import { describe, expect, it } from "vitest"
import { buildSnapshot } from "../snapshot/build"
import { createSnapshotSearch } from "./index"

describe("snapshot search", () => {
  it("ranks label matches and filters by role", () => {
    const snapshot = buildSnapshot({
      title: "Search",
      url: "https://example.com",
      metadata: {},
      root: {
        tag: "body",
        children: [
          { tag: "h2", role: "heading", text: "Database indexes" },
          { tag: "p", role: "note", text: "An index speeds database lookup" },
          { tag: "p", role: "note", text: "Unrelated content" },
        ],
      },
    })
    const search = createSnapshotSearch(snapshot)
    const results = search("database index", ["heading"], 5)
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ role: "heading" })
    expect(results[0].snippet).toContain("Database indexes")
  })
})
