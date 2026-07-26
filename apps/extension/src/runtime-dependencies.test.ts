import { describe, expect, it } from "vitest"
import packageJson from "../package.json"

describe("extension runtime dependencies", () => {
  it("declares zod directly so Parcel bundles shared schemas", () => {
    expect(packageJson.dependencies).toHaveProperty("zod")
    expect(packageJson.dependencies.zod).toMatch(/^3\.24\./)
  })
})
