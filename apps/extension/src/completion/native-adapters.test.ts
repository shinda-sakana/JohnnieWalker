import { describe, expect, it, vi } from "vitest"
import { createNativeControlAdapter, nearbyBlocks } from "./native-adapters"

function input(overrides: Record<string, unknown> = {}) {
  const listeners = new Map<string, Set<(event: { type: string }) => void>>()
  const target = {
    tagName: "TEXTAREA",
    type: "",
    value: "项目进入验证阶段",
    selectionStart: 4,
    selectionEnd: 4,
    dispatchEvent: vi.fn(),
    getBoundingClientRect: () => ({ left: 10, top: 20, right: 110, bottom: 40 }),
    closest: (selector: string) =>
      selector.includes("data-sensitive") && overrides.sensitive ? target : null,
    setRangeText(text: string, start: number, end: number) {
      target.value = target.value.slice(0, start) + text + target.value.slice(end)
      target.selectionStart = target.selectionEnd = start + text.length
    },
    addEventListener(type: string, listener: (event: { type: string }) => void) {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener(type: string, listener: (event: { type: string }) => void) {
      listeners.get(type)?.delete(listener)
    },
    emit(type: string, event: { type: string; inputType?: string; data?: string | null; isComposing?: boolean } = { type }) {
      listeners.get(type)?.forEach(listener => listener(event))
    },
    ...overrides,
  }
  return target
}

describe("native editor adapter", () => {
  it("reads bounded context and inserts through setRangeText", () => {
    const target = input()
    const adapter = createNativeControlAdapter({
      createInputEvent: () => ({ type: "input" }) as InputEvent,
    })
    expect(adapter.detect(target as never)).toBe(true)
    expect(adapter.readContext()).toMatchObject({ before: "项目进入", after: "验证阶段" })

    expect(adapter.insertText("后")).toEqual({ ok: true })
    expect(target.value).toBe("项目进入后验证阶段")
    expect(adapter.verifyInsertion("后")).toBe(true)
    expect(target.dispatchEvent).toHaveBeenCalledOnce()
  })

  it("rejects password, payment, and explicitly sensitive fields", () => {
    const adapter = createNativeControlAdapter()
    expect(adapter.detect(input({ tagName: "INPUT", type: "password" }) as never)).toBe(false)
    expect(
      adapter.detect(
        input({ tagName: "INPUT", type: "text", autocomplete: "cc-number" }) as never,
      ),
    ).toBe(false)
    expect(adapter.detect(input({ sensitive: true }) as never)).toBe(false)
  })

  it("classifies input, composition, selection, and blur events and cleans them up", () => {
    const target = input()
    const adapter = createNativeControlAdapter()
    adapter.detect(target as never)
    const changes: string[] = []
    const stop = adapter.observe(change => changes.push(change.type))

    target.emit("input")
    target.emit("compositionstart")
    target.emit("compositionend")
    target.emit("blur")
    stop()
    target.emit("input")

    expect(changes).toEqual(["input", "composition-start", "composition-end", "blur"])
  })

  it("preserves native input metadata for trusted delta verification", () => {
    const target = input()
    const adapter = createNativeControlAdapter()
    adapter.detect(target as never)
    const changes: unknown[] = []
    adapter.observe(change => changes.push(change))

    target.emit("beforeinput", {
      type: "beforeinput",
      inputType: "insertText",
      data: "验",
      isComposing: false,
    })
    target.emit("input", {
      type: "input",
      inputType: "insertText",
      data: "验",
      isComposing: false,
    })

    expect(changes).toEqual([
      { type: "before-input", inputType: "insertText", data: "验", isComposing: false },
      { type: "input", inputType: "insertText", data: "验", isComposing: false },
    ])
    expect(adapter.isSelectionCollapsed?.()).toBe(true)
  })

  it("uses bounded blocks around the caret instead of the beginning of the field", () => {
    const lines = ["first", "x".repeat(5_000), "caret line", "last"]
    expect(nearbyBlocks(lines.join("\n"), lines.join("\n").indexOf("caret"), 5)).toEqual([
      "first",
      "x".repeat(4_000),
      "caret line",
      "last",
    ])

    const target = input({
      value: `unrelated prefix\n${"a".repeat(5_000)}\ncaret paragraph\ntrailing`,
      selectionStart: 5_030,
      selectionEnd: 5_030,
    })
    const adapter = createNativeControlAdapter()
    adapter.detect(target as never)

    expect(adapter.readContext()?.blocks.every(block => Array.from(block).length <= 4_000)).toBe(true)
    expect(adapter.readContext()?.blocks).toContain("caret paragraph")
    expect(nearbyBlocks(`${"😀".repeat(4_000)}\ncaret`, 8_001)[0]?.length).toBeLessThanOrEqual(
      4_000,
    )
  })

  it("exposes the currently bound editor identity", () => {
    const first = input()
    const second = input({ value: "second" })
    const adapter = createNativeControlAdapter()
    adapter.detect(first as never)
    expect(adapter.binding?.()).toBe(first)
    adapter.detect(second as never)
    expect(adapter.binding?.()).toBe(second)
  })

  it("locates the native caret for the shared live tree", () => {
    const target = input({ selectionStart: 3, selectionEnd: 3 })
    const adapter = createNativeControlAdapter({ domPathFor: () => [2, 1] })
    adapter.detect(target as never)
    expect(adapter.locateCaretNode?.()).toEqual({ domPath: [2, 1], offset: 0 })
  })

  it("exposes a stable page structure for the bound native editor", () => {
    const target = input({ value: "Introduction\nImplementation details\nRisks" })
    const adapter = createNativeControlAdapter()
    adapter.detect(target as never)

    const first = adapter.readPageStructure?.()
    const second = adapter.readPageStructure?.()

    expect(first).toMatchObject({
      activeNodeId: expect.any(String),
      caretBefore: expect.any(String),
      nodes: [expect.objectContaining({ text: "Introduction\nImplementation details\nRisks" })],
    })
    expect(second?.nodes[0]?.id).toBe(first?.nodes[0]?.id)
  })
})
