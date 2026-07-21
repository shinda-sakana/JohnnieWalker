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
  it("normalizes linked distill references before validation and expansion", () => {
    const files = {
      "SKILL.md":
        "# Main\n\n> [distill:ref](references/a.md)\n\n[distill:ref](references/b.md)\n\n[Read more](references/a.md)",
      "references/a.md": "Quoted reference detail",
      "references/b.md": "Plain reference detail",
    }
    const normalized = validateSkillFiles(files)
    expect(normalized["SKILL.md"]).toContain("```distill:ref\nreferences/a.md\n```")
    expect(normalized["SKILL.md"]).toContain("```distill:ref\nreferences/b.md\n```")
    expect(normalized["SKILL.md"]).toContain("[Read more](references/a.md)")
    expect(expandReferences(files)).toContain("Quoted reference detail")
    expect(expandReferences(files)).toContain("Plain reference detail")
  })
  it("repairs a Markdown link accidentally used as a file key", () => {
    const normalized = validateSkillFiles({
      "SKILL.md": "# Pricing\n\n```distill:ref\nreferences/details.md\n```\n",
      "[details](references/details.md)": "# Details\n\nPricing evidence.",
    })
    expect(normalized["references/details.md"]).toContain("Pricing evidence")
    expect(normalized["[details](references/details.md)"]).toBeUndefined()
  })
  it("repairs a Markdown link used inside a distill reference block", () => {
    const files = {
      "SKILL.md": "# Main\n\n```distill:ref\n[参考：详细数据与示例](./references/detail.md)\n```",
      "references/detail.md": "Detailed evidence",
    }

    const normalized = validateSkillFiles(files)
    expect(normalized["SKILL.md"]).toContain("```distill:ref\nreferences/detail.md\n```")
    expect(expandReferences(files)).toContain("Detailed evidence")
  })
  it("normalizes plain blockquote references without consuming explanatory quotes", () => {
    const files = {
      "SKILL.md":
        "# Main\n\n> distill:ref references/related-documents.md\n\n> distill:ref references/notes.md extra explanation",
      "references/related-documents.md": "Related detail",
    }
    const normalized = validateSkillFiles(files)
    expect(normalized["SKILL.md"]).toContain("```distill:ref\nreferences/related-documents.md\n```")
    expect(normalized["SKILL.md"]).toContain("> distill:ref references/notes.md extra explanation")
    expect(expandReferences(files)).toContain("Related detail")
    expect(() =>
      validateSkillFiles({
        "SKILL.md": "> distill:ref ../secret.md",
      }),
    ).toThrow("safe relative")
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
    expect(() => validateSkillFiles({ "SKILL.md": "> [distill:ref](../secret.md)" })).toThrow(
      "safe relative",
    )
    expect(() =>
      validateSkillFiles({ "SKILL.md": "# Main", "[secret](../secret.md)": "hidden" }),
    ).toThrow("safe relative")
  })
})
