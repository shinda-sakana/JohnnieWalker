import { describe, expect, it } from "vitest"
import { createWritingAnchorRegistry } from "./anchor-registry"

function fixture(text = "原始文本") {
  const documentObject = {}
  const root: any = { isConnected: true, ownerDocument: documentObject, contains: (value: unknown) => value === node, dispatchEvent() {} }
  const node: any = {
    data: text,
    isConnected: true,
    ownerDocument: documentObject,
    parentNode: root,
    insertData(offset: number, value: string) { this.data = this.data.slice(0, offset) + value + this.data.slice(offset) },
  }
  return { documentObject, root, node }
}

describe("writing anchor registry", () => {
  it("keeps the last bookmark through blur but rejects anchored text mutation", () => {
    const { documentObject, root, node } = fixture()
    const registry = createWritingAnchorRegistry({ document: documentObject as Document })
    registry.observe({ node, root, offset: 2 })
    registry.blur()
    const frozen = registry.freeze()
    expect(frozen.ok).toBe(true)
    node.data = "变化文本"
    expect(registry.validate(frozen.ok ? frozen.anchor.anchorId : "")).toEqual({ ok: false, reason: "text-changed" })
  })

  it("rejects a React replacement even when the replacement has identical text", () => {
    const { documentObject, root, node } = fixture()
    const registry = createWritingAnchorRegistry({ document: documentObject as Document })
    registry.observe({ node, root, offset: 2 })
    const frozen = registry.freeze()
    node.isConnected = false
    const replacement = fixture(node.data).node
    root.contains = (value: unknown) => value === replacement
    expect(registry.validate(frozen.ok ? frozen.anchor.anchorId : "")).toEqual({ ok: false, reason: "node-detached" })
  })

  it("inserts once at the exact unchanged offset and then consumes the anchor", () => {
    const { documentObject, root, node } = fixture("前后")
    const registry = createWritingAnchorRegistry({ document: documentObject as Document })
    registry.observe({ node, root, offset: 1 })
    const frozen = registry.freeze()
    if (!frozen.ok) throw new Error("fixture did not freeze")

    expect(registry.insert(frozen.anchor.anchorId, "正文\n第二段")).toEqual({ ok: true })
    expect(node.data).toBe("前正文\n第二段后")
    expect(registry.insert(frozen.anchor.anchorId, "重复")).toEqual({ ok: false, reason: "consumed" })
  })
})
