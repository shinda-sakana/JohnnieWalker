import { describe, expect, it } from "vitest"
import {
  reconcilePreferenceSelection,
  selectablePreferenceSkills,
  togglePreferenceSkill,
} from "./preference-selection"

describe("manual preference selection", () => {
  const skills = [
    { id: "one", name: "One", enabled: true },
    { id: "two", name: "Two", enabled: false },
    { id: "three", name: "Three", enabled: true },
  ]

  it("offers only enabled preference Skills", () => {
    expect(selectablePreferenceSkills(skills)).toEqual([
      { id: "one", name: "One" },
      { id: "three", name: "Three" },
    ])
  })

  it("adds and removes a selection without automatic defaults", () => {
    expect(togglePreferenceSkill([], "one")).toEqual(["one"])
    expect(togglePreferenceSkill(["one", "three"], "one")).toEqual(["three"])
  })

  it("drops stale selections when available options refresh", () => {
    expect(
      reconcilePreferenceSelection(["one", "missing", "three"], [{ id: "three" }]),
    ).toEqual(["three"])
  })
})
