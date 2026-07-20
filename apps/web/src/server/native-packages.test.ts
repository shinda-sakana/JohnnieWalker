import { describe, expect, it } from "vitest"
import config from "../../next.config"

describe("native server packages", () => {
  it("keeps sqlite-vec outside the Turbopack server bundle", () => {
    expect(config.serverExternalPackages).toEqual(
      expect.arrayContaining(["better-sqlite3", "sqlite-vec", "sqlite-vec-windows-x64"]),
    )
  })
})
