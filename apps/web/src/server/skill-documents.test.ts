import { describe, expect, it } from "vitest"
import { expandReferences, normalizeDomain, validateSkillFiles } from "./skill-documents"

describe("domain skill documents", () => {
  it("normalizes subdomains to a registrable domain", () =>
    expect(normalizeDomain("https://docs.example.co.uk/page")).toBe("example.co.uk"))
  it("expands distill references recursively", () => {
    const files = {
      "SKILL.md": "# Main\n\n```distill:ref\nreferences/a.md\n```",
      "references/a.md": "## A\n\n```distill:ref\nreferences/b.md\n```",
      "references/b.md": "Detail",
    }
    expect(expandReferences(files)).toContain("Detail")
  })
  it("rejects traversal and reference cycles", () => {
    expect(() => validateSkillFiles({ "SKILL.md": "```distill:ref\n../secret.md\n```" })).toThrow(
      "safe relative",
    )
    expect(() =>
      expandReferences({
        "SKILL.md": "```distill:ref\nreferences/a.md\n```",
        "references/a.md": "```distill:ref\nSKILL.md\n```",
      }),
    ).toThrow("cycle")
  })
})
