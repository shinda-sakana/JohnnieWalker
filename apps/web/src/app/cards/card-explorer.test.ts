import { describe, expect, it } from "vitest"
import { filterCards, toggleExpanded } from "./card-explorer"

const cards = [
  { id: "one", favorite: true, preference: "like" as const },
  { id: "two", favorite: false, preference: "dislike" as const },
  { id: "three", favorite: false, preference: null },
]

describe("card explorer state", () => {
  it("filters cards without changing their stable IDs", () => {
    expect(filterCards(cards, "favorites").map(card => card.id)).toEqual(["one"])
    expect(filterCards(cards, "liked").map(card => card.id)).toEqual(["one"])
    expect(filterCards(cards, "disliked").map(card => card.id)).toEqual(["two"])
  })

  it("keeps expanded card identity independent from refreshed card objects", () => {
    const expanded = toggleExpanded(new Set<string>(), "one")
    expect(expanded.has("one")).toBe(true)
    expect(toggleExpanded(expanded, "one").has("one")).toBe(false)
  })
})
