import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const source = readFileSync(new URL("./semantic-icon.tsx", import.meta.url), "utf8")
const mapping = {
  dashboard: "DashboardOutlined",
  cards: "AppstoreOutlined",
  skill: "ReadOutlined",
  session: "HistoryOutlined",
  preferences: "SlidersOutlined",
  settings: "SettingOutlined",
  save: "SaveOutlined",
  restore: "RollbackOutlined",
  refresh: "ReloadOutlined",
  document: "FileTextOutlined",
  diff: "DiffOutlined",
  distill: "ExperimentOutlined",
  panel: "LayoutOutlined",
  favorite: "StarOutlined",
  like: "LikeOutlined",
  dislike: "DislikeOutlined",
} as const

describe("semantic icon mapping", () => {
  it("isolates the React-based icon library behind a Client Component boundary", () => {
    expect(source.startsWith('"use client"')).toBe(true)
  })

  it.each(Object.entries(mapping))("maps %s to %s", (name, component) => {
    expect(source).toContain(`${name}: ${component}`)
  })

  it("uses Ant Design components without SVG mask URLs", () => {
    expect(source).toContain('from "@ant-design/icons"')
    expect(source).not.toContain("--icon-url")
    expect(source).not.toContain("/icons/")
  })
})
