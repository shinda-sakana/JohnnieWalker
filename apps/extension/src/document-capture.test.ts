import { describe, expect, it } from "vitest"
import { captureDomNode, type DomNodeLike } from "./document-capture"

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
})
