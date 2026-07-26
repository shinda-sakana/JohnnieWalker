import { describe, expect, it } from "vitest"
import { captureDocumentFromLiveTree, captureDomNode, domPathForNode, type DomNodeLike } from "./document-capture"

const text = (value: string): DomNodeLike => ({ nodeType: 3, nodeValue: value })
const element = (
  tagName: string,
  children: DomNodeLike[] = [],
  extra: Partial<DomNodeLike> = {},
): DomNodeLike => ({
  nodeType: 1,
  tagName,
  childNodes: children,
  attributes: [],
  ...extra,
})

describe("DOM snapshot capture", () => {
  it("captures open and registered closed roots without sensitive form values", () => {
    const openHost = element("OPEN-CARD", [], {
      shadowRoot: element("#shadow-root", [element("P", [text("Open content")])]),
    })
    const closedHost = element("CLOSED-CARD")
    const closedRoot = element("#shadow-root", [element("P", [text("Closed content")])])
    const root = element("BODY", [
      openHost,
      closedHost,
      element("INPUT", [], {
        value: "secret-value",
        attributes: [{ name: "value", value: "secret-value" }],
      }),
    ])

    const captured = captureDomNode(root, host => (host === closedHost ? closedRoot : undefined))
    const serialized = JSON.stringify(captured)
    expect(serialized).toContain("Open content")
    expect(serialized).toContain("Closed content")
    expect(serialized).toContain("closed-captured")
    expect(serialized).not.toContain("secret-value")
  })

  it("marks inaccessible frames explicitly", () => {
    const frame = element("IFRAME", [], { src: "https://player.example/video" })
    Object.defineProperty(frame, "contentDocument", {
      get: () => {
        throw new Error("cross origin")
      },
    })
    const captured = captureDomNode(frame)
    expect(captured?.boundary).toEqual({
      kind: "frame",
      status: "cross-origin-unavailable",
      source: "https://player.example/video",
    })
  })

  it("limits initial structure depth and computes paths across ignored siblings", () => {
    const leaf = text("deep")
    const paragraph = element("P", [leaf])
    const ignored = element("SCRIPT", [text("ignore")])
    const section = element("SECTION", [ignored, paragraph])
    const root = element("BODY", [section])
    ;(section as any).parentNode = root
    ;(ignored as any).parentNode = section
    ;(paragraph as any).parentNode = section
    ;(leaf as any).parentNode = paragraph

    expect(captureDomNode(root, undefined, 1)).toEqual({
      tag: "body",
      attributes: {},
      children: [{ tag: "section", attributes: {}, children: [] }],
    })
    expect(domPathForNode(paragraph, root)).toEqual([0, 0])
  })

  it("reuses the authoritative live tree for distillation without duplicating descendants", () => {
    const capture = captureDocumentFromLiveTree({
      treeId: "tree", version: 4, title: "Live", url: "https://example.com", rootId: "root",
      nodes: {
        root: { id: "root", childIds: ["section"], domPath: [], tag: "body", attributes: {}, directText: "", aggregateText: "HeadingBody", stats: { childCount: 1, textChars: 11 } },
        section: { id: "section", parentId: "root", childIds: [], domPath: [0], tag: "section", attributes: { role: "main" }, directText: "HeadingBody", aggregateText: "HeadingBody", stats: { childCount: 0, textChars: 11 } },
      },
    })
    expect(capture).toEqual({
      title: "Live", url: "https://example.com", metadata: { liveTreeId: "tree", liveTreeVersion: 4 },
      root: { tag: "body", attributes: {}, children: [{ tag: "section", attributes: { role: "main" }, text: "HeadingBody", children: [] }] },
    })
  })
})
