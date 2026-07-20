import { describe, expect, it } from "vitest"
import {
  ancestorDirectories,
  buildFileTree,
  defaultDocument,
  prepareMarkdownReferences,
  resolveSkillDocumentLink,
  filterSkillsByDomain,
  selectSkillForDomain,
} from "./skill-browser"

describe("knowledge Skill package browser", () => {
  const files = {
    "references/zeta.md": "Z",
    "SKILL.md": "Main",
    "references/guides/setup.md": "Setup",
    "references/alpha.md": "A",
  }

  it("builds a directory-first tree with SKILL.md first at the root", () => {
    const tree = buildFileTree(files)
    expect(tree.map(node => [node.type, node.name])).toEqual([
      ["file", "SKILL.md"],
      ["directory", "references"],
    ])
    expect(tree[1].children?.map(node => node.name)).toEqual(["guides", "alpha.md", "zeta.md"])
  })

  it("selects an entry document and identifies ancestor directories", () => {
    expect(defaultDocument(files)).toBe("SKILL.md")
    expect(defaultDocument({ "references/a.md": "A" })).toBe("references/a.md")
    expect(ancestorDirectories("references/guides/setup.md")).toEqual([
      "references",
      "references/guides",
    ])
  })

  it("turns every distill reference syntax into an internal reference link", () => {
    const markdown = [
      "```distill:ref\nreferences/alpha.md\n```",
      "> [distill:ref](references/zeta.md)",
      "> distill:ref references/guides/setup.md",
      "```js\nconsole.log('untouched')\n```",
    ].join("\n\n")
    const transformed = prepareMarkdownReferences(markdown)
    expect(transformed.match(/distill-ref:/g)).toHaveLength(3)
    expect(transformed).toContain("```js")
  })

  it("resolves only safe Markdown documents inside the package", () => {
    expect(resolveSkillDocumentLink("references/alpha.md", "SKILL.md", files)).toBe(
      "references/alpha.md",
    )
    expect(resolveSkillDocumentLink("../alpha.md", "references/guides/setup.md", files)).toBe(
      "references/alpha.md",
    )
    expect(resolveSkillDocumentLink("../../secret.md", "SKILL.md", files)).toBeNull()
    expect(resolveSkillDocumentLink("https://example.com/a.md", "SKILL.md", files)).toBeNull()
  })

  it("filters by domain and falls back to the first matching Skill", () => {
    const skills = [
      { id: "a", domain: "a.example" },
      { id: "b", domain: "b.example" },
    ]
    expect(filterSkillsByDomain(skills, "all").map(item => item.id)).toEqual(["a", "b"])
    expect(filterSkillsByDomain(skills, "b.example").map(item => item.id)).toEqual(["b"])
    expect(selectSkillForDomain(skills, "b.example", "a")).toBe("b")
    expect(selectSkillForDomain(skills, "all", "a")).toBe("a")
  })
})
