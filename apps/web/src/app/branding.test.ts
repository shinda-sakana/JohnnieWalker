import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const webRoot = resolve(import.meta.dirname, "../..")
const repoRoot = resolve(webRoot, "../..")
const readWeb = (path: string) => readFileSync(resolve(webRoot, path), "utf8")
const readRepo = (path: string) => readFileSync(resolve(repoRoot, path), "utf8")

describe("management branding", () => {
  it("uses JohnnieWalker in user-visible management UI brand locations", () => {
    const layout = readWeb("src/app/layout.tsx")

    expect(layout).toContain('title: "JohnnieWalker"')
    expect(layout).toContain('aria-label="JohnnieWalker 首页"')
    expect(layout).toContain("<strong>JohnnieWalker</strong>")
    expect(layout).toContain('<img className="brand-mark" src="/johnniewalker-icon.png" alt="" />')
    expect(layout).not.toContain('<span className="brand-mark"')
  })

  it("uses JohnnieWalker as the product name in project documentation", () => {
    expect(readRepo("README.md")).toMatch(/^# JohnnieWalker\n\nJohnnieWalker /)
    expect(readRepo("DESIGN.md")).toContain("# Design System: JohnnieWalker Warm Workspace")
    expect(readRepo("DESIGN.md")).toContain("JohnnieWalker feels like")
  })

  it("keeps internal package and database identifiers stable", () => {
    expect(readRepo("package.json")).toContain('"name": "browser-distill"')
    expect(readRepo("README.md")).toContain("@browser-distill/extension")
    expect(readRepo("README.md")).toContain("browser-distill.db")
  })

  it("pairs every primary navigation entry with a semantic icon", () => {
    const layout = readWeb("src/app/layout.tsx")

    for (const name of ["dashboard", "cards", "skill", "session", "preferences", "settings"]) {
      expect(layout).toContain(`"${name}"`)
    }
    expect(layout).toContain("<Icon")
    expect(layout).toContain("size={18}")
  })

  it("keeps approved primary actions labeled alongside their icons", () => {
    const actions = readWeb("src/app/skills/actions.tsx")
    const preview = readWeb("src/app/knowledge-skills/preview.tsx")
    const sessions = readWeb("src/app/read-sessions/read-session-explorer.tsx")

    expect(actions).toContain('<Icon name="save" />')
    expect(actions).toContain('<Icon name="restore" />')
    expect(preview).toContain('<Icon name="restore" />')
    expect(sessions).toContain('<Icon name="refresh" />')
    for (const source of [actions, preview, sessions]) expect(source).toContain("icon-label")
  })
})
