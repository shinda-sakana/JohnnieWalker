import { describe, expect, it, vi } from "vitest"
import type { EditorAdapter, EditorChange } from "./editor"
import { createCompletionController, type ControllerEventSource } from "./controller"

const candidates = [
  "项目进入验证阶段后安排回归测试",
  "同步整理变更记录和发布计划",
  "风险同步登记并明确负责人",
  "先确认关键假设和验收边界",
]

function harness() {
  const listeners = new Map<string, Set<(event: any) => void>>()
  const source: ControllerEventSource = {
    addEventListener(type, listener) {
      const set = listeners.get(type) ?? new Set()
      set.add(listener)
      listeners.set(type, set)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
  }
  const emit = (type: string, event: any = { type }) =>
    listeners.get(type)?.forEach(listener => listener(event))
  const editorListeners = new Set<(change: EditorChange) => void>()
  let fingerprint = "anchor:1"
  let inserted = ""
  const adapter: EditorAdapter = {
    id: "test-editor",
    detect: target => target === activeTarget,
    readContext: () => ({ before: "项目进入验证阶段", after: "", blocks: ["当前段落"] }),
    getCaretRect: () => ({ left: 10, top: 100, right: 12, bottom: 120 }) as DOMRect,
    fingerprint: () => fingerprint,
    insertText: text => {
      inserted = text
      fingerprint = "anchor:after-insert"
      return { ok: true }
    },
    verifyInsertion: text => text === inserted,
    observe: listener => {
      editorListeners.add(listener)
      return () => editorListeners.delete(listener)
    },
  }
  const activeTarget = {} as EventTarget
  const timers: Array<{ callback: () => void; delay: number; cleared: boolean }> = []
  const complete = vi.fn(async (request: any, _signal?: AbortSignal) => ({
    candidates,
    knowledgeUsed: false,
    sources: [],
    anchorFingerprint: request.anchorFingerprint,
    revision: request.revision,
  }))
  const popup = {
    show: vi.fn(),
    showLoading: vi.fn(),
    close: vi.fn(),
    destroy: vi.fn(),
  }
  const controller = createCompletionController({
    adapters: [adapter],
    popup,
    complete,
    eventSource: source,
    getActiveTarget: () => activeTarget,
    pageUrl: "https://example.com/doc",
    pageTitle: "Example",
    setTimer(callback, delay) {
      const timer = { callback, delay, cleared: false }
      timers.push(timer)
      return timer
    },
    clearTimer(timer) {
      ;(timer as (typeof timers)[number]).cleared = true
    },
  })
  return {
    adapter,
    complete,
    controller,
    editorListeners,
    emit,
    get inserted() {
      return inserted
    },
    popup,
    timers,
    setFingerprint(value: string) {
      fingerprint = value
    },
  }
}

describe("completion controller", () => {
  it("waits 1000ms before requesting and renders every returned branch", async () => {
    const test = harness()
    test.controller.start()
    expect(test.timers.at(-1)?.delay).toBe(1_000)
    expect(test.complete).not.toHaveBeenCalled()

    test.timers.at(-1)?.callback()
    expect(test.popup.showLoading).toHaveBeenCalledWith(
      expect.objectContaining({ left: 10, top: 100 }),
    )
    await vi.waitFor(() => expect(test.complete).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(test.popup.show).toHaveBeenCalled())
    expect(test.popup.show.mock.calls.at(-1)?.[0]).toHaveLength(4)
  })

  it("aborts an old request when the user moves the caret", () => {
    const test = harness()
    let signal: AbortSignal | undefined
    test.complete.mockImplementation((_request: any, nextSignal?: AbortSignal) => {
      signal = nextSignal
      return new Promise(() => undefined)
    })
    test.controller.start()
    test.timers.at(-1)?.callback()
    test.setFingerprint("anchor:2")
    test.emit("selectionchange")

    expect(signal?.aborted).toBe(true)
    expect(test.timers.at(-1)?.delay).toBe(1_000)
  })

  it("uses number keys to insert the first compressed edge and keeps the new anchor", async () => {
    const test = harness()
    test.controller.start()
    test.timers.at(-1)?.callback()
    await vi.waitFor(() => expect(test.popup.show).toHaveBeenCalled())
    const preventDefault = vi.fn()

    test.emit("keydown", { key: "1", defaultPrevented: false, preventDefault })

    expect(preventDefault).toHaveBeenCalledOnce()
    expect(test.inserted).toBe("项目进入验证阶段后安排回归测试")
    await vi.waitFor(() => expect(test.complete).toHaveBeenCalledTimes(2))
    expect(test.complete.mock.calls[1][0].anchorFingerprint).toBe("anchor:after-insert")
  })

  it("does not intercept keys while the editor is composing", async () => {
    const test = harness()
    test.controller.start()
    test.editorListeners.forEach(listener => listener({ type: "composition-start" }))
    const preventDefault = vi.fn()

    test.emit("keydown", { key: "1", defaultPrevented: false, preventDefault })

    expect(preventDefault).not.toHaveBeenCalled()
    expect(test.complete).not.toHaveBeenCalled()
  })

  it("accepts pointer selection from the popup without moving focus", async () => {
    const test = harness()
    test.controller.start()
    test.timers.at(-1)?.callback()
    await vi.waitFor(() => expect(test.popup.show).toHaveBeenCalled())
    const firstEdge = test.popup.show.mock.calls.at(-1)?.[0][0]

    test.controller.select(firstEdge.id)

    expect(test.inserted).toBe(firstEdge.text)
  })

  it("re-subscribes when a singleton adapter binds to another editor", () => {
    const listeners = new Map<EventTarget, Set<(change: EditorChange) => void>>()
    const first = {} as EventTarget
    const second = {} as EventTarget
    let active = first
    let bound = first
    const adapter: EditorAdapter = {
      id: "singleton",
      detect(target) {
        if (target !== first && target !== second) return false
        bound = target
        return true
      },
      binding: () => bound,
      readContext: () => ({ before: "", after: "", blocks: [] }),
      getCaretRect: () => undefined,
      fingerprint: () => (bound === first ? "first" : "second"),
      insertText: () => ({ ok: false, reason: "unused" }),
      verifyInsertion: () => false,
      observe(listener) {
        const set = listeners.get(bound) ?? new Set()
        set.add(listener)
        listeners.set(bound, set)
        const observed = bound
        return () => listeners.get(observed)?.delete(listener)
      },
    }
    const test = harness()
    const global = new Map<string, (event: any) => void>()
    const actual = createCompletionController({
      adapters: [adapter],
      popup: test.popup,
      complete: test.complete,
      eventSource: {
        addEventListener: (type, listener) => global.set(type, listener),
        removeEventListener: type => global.delete(type),
      },
      getActiveTarget: () => active,
      setTimer: () => 1,
      clearTimer: () => undefined,
      pageUrl: "https://example.com",
      pageTitle: "Example",
    })
    actual.start()
    expect(listeners.get(first)?.size).toBe(1)
    active = second
    global.get("focusin")?.({ type: "focusin" })
    expect(listeners.get(first)?.size).toBe(0)
    expect(listeners.get(second)?.size).toBe(1)
  })
})
