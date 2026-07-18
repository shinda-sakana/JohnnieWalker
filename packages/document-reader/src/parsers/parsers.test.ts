import { describe, expect, it } from "vitest"
import { classifyPage } from "../classifiers"
import { pageFixtures } from "../fixtures/pages"
import { parseRegions } from "./index"

describe("parseRegions", () => {
  it.each([
    ["article", ["body", "comments"]],
    ["video", ["media", "transcript", "comments"]],
    ["qa", ["question", "answers"]],
    ["product", ["product", "specifications", "reviews"]],
    ["repository", ["readme", "tree"]],
    ["search", ["results"]],
  ] as const)("extracts semantic regions for %s", (fixture, expectedRoles) => {
    const tree = pageFixtures[fixture]
    const document = parseRegions(tree, classifyPage(tree))
    expect(document.regions.map(region => region.role)).toEqual(
      expect.arrayContaining([...expectedRoles]),
    )
  })

  it("uses landmarks for generic pages", () => {
    const tree = pageFixtures.generic
    const document = parseRegions(tree, classifyPage(tree))
    expect(document.regions.map(region => region.role)).toEqual(
      expect.arrayContaining(["banner", "main"]),
    )
  })
})
