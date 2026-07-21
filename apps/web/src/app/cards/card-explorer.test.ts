import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { filterCards, groupCardsByUpdate, latestCardUpdate, toggleExpanded } from "./card-explorer"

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

  it("uses the newest version as the card update time with a creation fallback", () => {
    expect(
      latestCardUpdate({
        createdAt: "2026-07-18T08:00:00.000Z",
        versions: [
          { createdAt: "2026-07-19T08:00:00.000Z" },
          { createdAt: "2026-07-21T08:00:00.000Z" },
        ],
      }),
    ).toBe(Date.parse("2026-07-21T08:00:00.000Z"))
    expect(latestCardUpdate({ createdAt: "2026-07-18T08:00:00.000Z", versions: [] })).toBe(
      Date.parse("2026-07-18T08:00:00.000Z"),
    )
  })

  it("groups cards by local update day and orders newest first", () => {
    const now = new Date(2026, 6, 22, 12).getTime()
    const timelineCards = [
      {
        id: "older",
        createdAt: new Date(2026, 6, 18, 9).toISOString(),
        versions: [],
      },
      {
        id: "today-later",
        createdAt: new Date(2026, 6, 22, 11).toISOString(),
        versions: [],
      },
      {
        id: "yesterday",
        createdAt: new Date(2026, 6, 21, 15).toISOString(),
        versions: [],
      },
      {
        id: "today-earlier",
        createdAt: new Date(2026, 6, 22, 8).toISOString(),
        versions: [],
      },
      { id: "invalid", createdAt: "not-a-date", versions: [] },
    ]

    const groups = groupCardsByUpdate(timelineCards, now)
    expect(groups.map(group => group.label)).toEqual(["今天", "昨天", "2026年7月18日", "未知时间"])
    expect(groups[0].cards.map(card => card.id)).toEqual(["today-later", "today-earlier"])
    expect(groups.flatMap(group => group.cards.map(card => card.id))).toEqual([
      "today-later",
      "today-earlier",
      "yesterday",
      "older",
      "invalid",
    ])
  })

  it("filters before building timeline groups", () => {
    const now = new Date(2026, 6, 22, 12).getTime()
    const filtered = filterCards(
      [
        {
          id: "favorite",
          favorite: true,
          preference: null,
          createdAt: new Date(2026, 6, 22, 10).toISOString(),
          versions: [],
        },
        {
          id: "ordinary",
          favorite: false,
          preference: null,
          createdAt: new Date(2026, 6, 21, 10).toISOString(),
          versions: [],
        },
      ],
      "favorites",
    )
    expect(groupCardsByUpdate(filtered, now).map(group => group.label)).toEqual(["今天"])
  })

  it("renders filtered groups as a semantic timeline while preserving card controls", () => {
    const source = readFileSync(new URL("./card-explorer.tsx", import.meta.url), "utf8")
    expect(source).toContain("groupCardsByUpdate(visible")
    expect(source).toContain('className="knowledge-timeline"')
    expect(source).toContain('className="timeline-group-label"')
    expect(source).toContain('className="timeline-group-node"')
    expect(source).toContain('className="knowledge-masonry"')
    expect(source).not.toContain('className="timeline-card-node"')
    expect(source).toContain("feedback(card")
    expect(source).toContain("toggleExpanded(current, card.id)")
  })

  it("renders favorite and preference feedback as accessible icon-only controls", () => {
    const source = readFileSync(new URL("./card-explorer.tsx", import.meta.url), "utf8")

    for (const name of ["favorite", "like", "dislike"]) {
      expect(source).toContain(`<Icon name="${name}" />`)
    }
    expect(source).toContain("aria-pressed={card.favorite}")
    expect(source).toContain('aria-pressed={card.preference === "like"}')
    expect(source).toContain('aria-pressed={card.preference === "dislike"}')
    expect(source.match(/aria-label=/g)).toHaveLength(3)
    expect(source.match(/title=/g)).toHaveLength(3)
  })
})
