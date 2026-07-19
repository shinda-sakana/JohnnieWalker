import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const root = resolve(import.meta.dirname, "..")
const read = (path: string) => readFileSync(resolve(root, path), "utf8")

describe("extension branding", () => {
  it("uses JohnnieWalker for every user-visible product name", () => {
    const packageJson = JSON.parse(read("package.json"))

    expect(packageJson.displayName).toBe("JohnnieWalker")
    expect(read("popup.tsx")).toContain("<b>JohnnieWalker</b>")
    expect(read("options.tsx")).toContain(
      '<span className="eyebrow">JohnnieWalker</span>',
    )
  })

  it("keeps internal package naming stable", () => {
    const packageJson = JSON.parse(read("package.json"))

    expect(packageJson.name).toBe("@browser-distill/extension")
  })
})
