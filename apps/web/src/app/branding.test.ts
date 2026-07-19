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
    expect(layout).toContain(
      '<img className="brand-mark" src="/johnniewalker-icon.png" alt="" />',
    )
    expect(layout).not.toContain('<span className="brand-mark"')
  })

  it("uses JohnnieWalker as the product name in project documentation", () => {
    expect(readRepo("README.md")).toMatch(/^# JohnnieWalker\n\nJohnnieWalker /)
    expect(readRepo("DESIGN.md")).toContain(
      "# Design System: JohnnieWalker Warm Workspace",
    )
    expect(readRepo("DESIGN.md")).toContain("JohnnieWalker feels like")
  })

  it("keeps internal package and database identifiers stable", () => {
    expect(readRepo("package.json")).toContain('"name": "browser-distill"')
    expect(readRepo("README.md")).toContain("@browser-distill/extension")
    expect(readRepo("README.md")).toContain("browser-distill.db")
  })
})
