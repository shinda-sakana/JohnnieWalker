import { describe, expect, it } from "vitest"
import { pageFixtures } from "../fixtures/pages"
import { classifyPage } from "./index"

describe("classifyPage", () => {
  it.each([
    ["article", "blog", "article"],
    ["video", "video", "media"],
    ["qa", "qa", "community"],
    ["product", "product", "commerce"],
    ["repository", "repository", "developer"],
    ["search", "search", "information"],
    ["saas", "dashboard", "application"],
  ] as const)("classifies %s pages", (fixture, kind, family) => {
    const classification = classifyPage(pageFixtures[fixture])
    expect(classification.kind).toBe(kind)
    expect(classification.family).toBe(family)
    expect(classification.confidence).toBeGreaterThanOrEqual(0.55)
    expect(classification.signals.length).toBeGreaterThan(0)
  })

  it("falls back when no specialist has enough evidence", () => {
    expect(classifyPage(pageFixtures.generic)).toMatchObject({ kind: "generic", family: "generic" })
  })
})
