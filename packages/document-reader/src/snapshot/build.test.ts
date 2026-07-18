import { describe, expect, it } from "vitest"
import { captureDocumentSchema, snapshotTreeSchema } from "../contracts"
import { buildSnapshot } from "./build"

const fixture = captureDocumentSchema.parse({
  title: "Example article",
  url: "https://example.com/article",
  description: "An example",
  metadata: { canonical: "https://example.com/article" },
  root: {
    tag: "body",
    children: [
      { tag: "script", text: "steal()" },
      {
        tag: "main",
        attributes: { role: "main", onclick: "steal()", "aria-label": "Article" },
        children: [
          { tag: "h1", text: "A title" },
          { tag: "p", text: "First paragraph" },
          { tag: "input", attributes: { value: "secret-input-value", type: "password" } },
          {
            tag: "shadow-root",
            boundary: { kind: "shadow", mode: "open" },
            children: [{ tag: "p", text: "Inside shadow" }],
          },
          {
            tag: "iframe",
            boundary: {
              kind: "frame",
              status: "cross-origin-unavailable",
              source: "https://player.example/video",
            },
          },
        ],
      },
    ],
  },
})

describe("buildSnapshot", () => {
  it("creates deterministic nodes and separates direct text", () => {
    const first = buildSnapshot(fixture)
    const second = buildSnapshot(fixture)
    const main = first.root.children[0]

    expect(main.role).toBe("main")
    expect(main.text).toBeUndefined()
    expect(main.children[0].text).toBe("A title")
    expect(second.root.children[0].id).toBe(main.id)
    expect(snapshotTreeSchema.parse(first)).toEqual(first)
  })

  it("excludes executable and sensitive content while preserving boundaries", () => {
    const snapshot = buildSnapshot(fixture)
    const serialized = JSON.stringify(snapshot)

    expect(serialized).not.toContain("steal")
    expect(serialized).not.toContain("secret-input-value")
    expect(serialized).toContain("Inside shadow")
    expect(serialized).toContain('"mode":"open"')
    expect(serialized).toContain("cross-origin-unavailable")
    expect(serialized).toContain("https://player.example/video")
  })
})
