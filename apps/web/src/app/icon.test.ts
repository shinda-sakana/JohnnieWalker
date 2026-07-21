import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const names = [
  "dashboard",
  "cards",
  "skill",
  "session",
  "preferences",
  "settings",
  "save",
  "restore",
  "refresh",
  "document",
  "diff",
  "distill",
  "panel",
  "favorite",
  "like",
  "dislike",
] as const

describe("semantic icon assets", () => {
  it.each(names)("keeps %s identical in Web and extension", name => {
    const web = readFileSync(resolve(process.cwd(), `public/icons/${name}.svg`), "utf8")
    const extension = readFileSync(
      resolve(process.cwd(), `../extension/src/assets/icons/${name}.svg`),
      "utf8",
    )

    expect(web).toContain("<svg")
    expect(extension).toBe(web)
  })
})
