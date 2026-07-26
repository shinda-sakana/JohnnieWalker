import { describe, expect, it } from "vitest"
import { mutationRecordsToPatches } from "./dom-observer"

describe("DOM mutation normalization", () => {
  it("converts text and safe attribute changes into narrow patches", () => {
    const text = { nodeType: 3, nodeValue: "updated" }
    const element = {
      nodeType: 1,
      tagName: "P",
      attributes: [
        { name: "aria-label", value: "Summary" },
        { name: "onclick", value: "secret()" },
        { name: "value", value: "private" },
      ],
    }
    const ids = new Map<unknown, string>([[text, "text"], [element, "element"]])
    const patches = mutationRecordsToPatches([
      { type: "characterData", target: text },
      { type: "attributes", target: element, attributeName: "aria-label" },
    ] as never, node => ids.get(node))

    expect(patches).toEqual([
      { type: "updateText", nodeId: "text", directText: "updated" },
      { type: "updateAttributes", nodeId: "element", attributes: { "aria-label": "Summary" } },
    ])
  })

  it("captures inserted nodes and removes known nodes", () => {
    const parent = { nodeType: 1, tagName: "DIV", childNodes: [] as unknown[] }
    const added = { nodeType: 1, tagName: "SPAN", attributes: [], childNodes: [{ nodeType: 3, nodeValue: "new" }] }
    parent.childNodes.push(added)
    const removed = { nodeType: 1, tagName: "P" }
    const ids = new Map<unknown, string>([[parent, "parent"], [removed, "removed"]])
    const patches = mutationRecordsToPatches([
      { type: "childList", target: parent, addedNodes: [added], removedNodes: [removed] },
    ] as never, node => ids.get(node))

    expect(patches).toEqual([
      { type: "removeNode", nodeId: "removed" },
      { type: "insertNode", parentId: "parent", index: 0, node: { tag: "span", attributes: {}, children: [{ tag: "#text", text: "new" }] } },
    ])
  })

  it("indexes inserted nodes among capturable siblings", () => {
    const whitespace = { nodeType: 3, nodeValue: "   " }
    const script = { nodeType: 1, tagName: "SCRIPT", childNodes: [] }
    const preceding = { nodeType: 1, tagName: "P", childNodes: [] }
    const added = { nodeType: 1, tagName: "SPAN", attributes: [], childNodes: [] }
    const parent = {
      nodeType: 1,
      tagName: "DIV",
      childNodes: [whitespace, script, preceding, added],
    }

    const patches = mutationRecordsToPatches([
      { type: "childList", target: parent, addedNodes: [added] },
    ] as never, node => node === parent ? "parent" : undefined)

    expect(patches).toEqual([
      { type: "insertNode", parentId: "parent", index: 1, node: { tag: "span", attributes: {}, children: [] } },
    ])
  })
})
