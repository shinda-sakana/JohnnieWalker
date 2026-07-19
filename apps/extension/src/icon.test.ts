import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import sharp from "sharp"
import { describe, expect, it } from "vitest"

describe("extension icon", () => {
  it("uses the approved warm palette and icon construction cues", async () => {
    const root = resolve(import.meta.dirname, "..")
    const script = await readFile(resolve(root, "scripts/create-icon.mjs"), "utf8")

    expect(script).toContain("#24201c")
    expect(script).toContain("#c96f45")
    expect(script).toContain("#f3e9dd")
    expect(script).toContain('id="bottle"')
    expect(script).toContain('id="diagonal-label"')
    expect(script).toContain('id="knowledge-sprout"')
    expect(script).not.toContain('id="open-book"')

    const metadata = await sharp(resolve(root, "assets/icon.png")).metadata()
    expect(metadata).toMatchObject({ width: 512, height: 512, format: "png" })
  })

  it("shares the generated icon with both product brand areas", async () => {
    const extensionRoot = resolve(import.meta.dirname, "..")
    const repoRoot = resolve(extensionRoot, "../..")
    const extensionIcon = resolve(extensionRoot, "assets/icon.png")
    const webIcon = resolve(repoRoot, "apps/web/public/johnniewalker-icon.png")
    const popup = await readFile(resolve(extensionRoot, "popup.tsx"), "utf8")

    expect(existsSync(webIcon)).toBe(true)
    expect(await readFile(webIcon)).toEqual(await readFile(extensionIcon))
    expect(popup).toContain('import iconUrl from "url:./assets/icon.png"')
    expect(popup).toContain('<img className="brand-mark" src={iconUrl} alt="" />')
    expect(popup).not.toContain('<span className="brand-mark"')
  })
})
