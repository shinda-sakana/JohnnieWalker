import { describe, expect, it } from "vitest"
import packageJson from "../package.json"
import sharedPackageJson from "../../../packages/shared/package.json"
import documentReaderPackageJson from "../../../packages/document-reader/package.json"

describe("extension runtime dependencies", () => {
  it("pins one exact Zod version across every schema package Parcel bundles", () => {
    expect(packageJson.dependencies).toHaveProperty("zod")
    expect(packageJson.dependencies.zod).toBe(sharedPackageJson.dependencies.zod)
    expect(packageJson.dependencies.zod).toBe(documentReaderPackageJson.dependencies.zod)
    expect(packageJson.dependencies.zod).toBe("3.24.4")
    expect(packageJson.dependencies.zod).not.toMatch(/[~^*]/)
  })
})
