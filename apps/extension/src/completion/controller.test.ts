import { describe, expect, it, vi } from "vitest"
import type { EditorAdapter, EditorChange } from "./editor"
import { createCompletionController, type ControllerEventSource } from "./controller"
import { toPopupRows } from "./popup"

const candidates = [
  "项目进入验证阶段后安排回归测试",
  "同步整理变更记录和发布计划",
  "风险同步登记并明确负责人",
  "先确认关键假设和验收边界",
]

function harness(debug?: ReturnType<typeof vi.fn>) {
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
  let context = { before: "项目进入验证阶段", after: "", blocks: ["当前段落"] }
  let inserted = ""
  let caretRect: DOMRect | undefined = ({ left: 10, top: 100, right: 12, bottom: 120 }) as DOMRect
  const adapter: EditorAdapter = {
    id: "test-editor",
    detect: target => target === activeTarget,
    isSelectionCollapsed: () => true,
    readContext: () => context,
    getCaretRect: () => caretRect,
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
    debug,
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
    setContext(value: typeof context) {
      context = value
    },
    setCaretRect(value: DOMRect | undefined) {
      caretRect = value
    },
  }
}

describe("completion controller", () => {
  it("combines a stable tree anchor with current adapter caret text", async () => {
    const test = harness()
    test.setContext({ before: "live before", after: "live after", blocks: ["current block"] })
    const active = { id: "paragraph", parentId: "section", childIds: [], domPath: [2, 7], tag: "p", attributes: {}, directText: "stale tree text", stats: { childCount: 0, textChars: 15 } }
    const section = { id: "section", childIds: ["paragraph"], domPath: [2], tag: "section", attributes: {}, directText: "", stats: { childCount: 1, textChars: 15 } }
    const liveTree = {
      flush: vi.fn(async () => ({ treeId: "tree", version: 2 })),
      locateCaret: vi.fn(async () => ({ treeId: "tree", nodeId: "paragraph", offset: 4, mappingMode: "ancestor", targetDepth: 3, matchedDepth: 2 })),
      getInitialDisclosure: vi.fn(async () => ({ treeId: "tree", version: 2, nodes: [{ ...section, depth: 0 }, { ...active, depth: 1 }] })),
      getCaretDisclosure: vi.fn(async () => ({
        treeId: "tree", version: 2, activeNodeId: "paragraph", ancestors: [section], active,
        precedingSiblings: [], followingSiblings: [], children: [],
        caret: { before: "stal", after: "e tree text" },
      })),
    }
    const stream = vi.fn(async (_input: any) => undefined)
    const controller = createCompletionController({
      adapters: [{ ...test.adapter, detect: () => true }], popup: test.popup, stream,
      liveTree: liveTree as any,
      eventSource: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      getActiveTarget: () => ({}) as EventTarget,
      pageUrl: "https://example.com", pageTitle: "Doc",
      setTimer(callback) { callback(); return 1 }, clearTimer: vi.fn(),
    })

    controller.start()
    await vi.waitFor(() => expect(stream).toHaveBeenCalledOnce())

    expect(stream.mock.calls[0]?.[0].documentContext).toMatchObject({
      activeNodeId: "paragraph",
      caretDisclosure: {
        active: { directText: "stale tree text" },
        caret: { before: "live before", after: "live after" },
      },
    })
    controller.destroy()
  })

  it("records why loading closes when the caret rectangle is unavailable", () => {
    const debug = vi.fn()
    const test = harness(debug)
    test.setCaretRect(undefined)

    test.controller.start()
    test.timers.at(-1)?.callback()

    expect(debug).toHaveBeenCalledWith(
      "popup",
      "popup-close",
      expect.objectContaining({ reason: "caret-rect-unavailable", requestId: expect.any(String) }),
    )
  })

  it("streams seed previews after the idle delay and cancels on anchor movement", async () => {
    const test = harness()
    const debug = vi.fn()
    let renderCountAfterTerminal = 0
    let renderCountAfterPhaseComplete = 0
    const stream = vi.fn(
      async (_input: unknown, handlers: { onEvent(event: any): void }, signal?: AbortSignal) => {
        handlers.onEvent({
          sessionId: "s",
          requestFamilyId: "f",
          anchorFingerprint: "anchor:1",
          pageContextVersion: 0,
          trieRevision: 1,
          phase: "fast-seed",
          event: { type: "candidate-start", candidateId: "c1", baseRevision: 1 },
        })
        handlers.onEvent({
          sessionId: "s",
          requestFamilyId: "f",
          anchorFingerprint: "anchor:1",
          pageContextVersion: 0,
          trieRevision: 1,
          phase: "fast-seed",
          event: { type: "append", candidateId: "c1", sequence: 1, text: "a".repeat(50) },
        })
        handlers.onEvent({
          sessionId: "s",
          requestFamilyId: "f",
          anchorFingerprint: "anchor:1",
          pageContextVersion: 0,
          trieRevision: 1,
          phase: "fast-seed",
          event: { type: "terminal", candidateId: "c1", sequence: 2 },
        })
        renderCountAfterTerminal = test.popup.show.mock.calls.length
        handlers.onEvent({
          sessionId: "s",
          requestFamilyId: "f",
          anchorFingerprint: "anchor:1",
          pageContextVersion: 0,
          trieRevision: 1,
          phase: "fast-seed",
          event: { type: "phase-complete", terminalCount: 1 },
        })
        renderCountAfterPhaseComplete = test.popup.show.mock.calls.length
      },
    )
    const controller = createCompletionController({
      adapters: [{ ...test.adapter, detect: () => true }],
      popup: test.popup,
      stream,
      eventSource: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      getActiveTarget: () => ({}) as EventTarget,
      pageUrl: "https://example.com",
      pageTitle: "Doc",
      setTimer(callback) {
        callback()
        return 1
      },
      clearTimer: vi.fn(),
      debug,
    })
    controller.start()
    await vi.waitFor(() => expect(test.popup.show).toHaveBeenCalled())
    expect(test.popup.show.mock.calls.at(-1)?.[0][0]).toMatchObject({
      text: "a".repeat(50),
      selectable: true,
    })
    expect(debug).toHaveBeenCalledWith("latency", "request-open", expect.anything())
    expect(debug).toHaveBeenCalledWith(
      "latency",
      "first-preview",
      expect.objectContaining({ elapsedMs: expect.any(Number) }),
    )
    expect(debug).toHaveBeenCalledWith(
      "latency",
      "first-terminal",
      expect.objectContaining({ elapsedMs: expect.any(Number) }),
    )
    const traced = debug.mock.calls
      .map(([category, name, data]) => ({ category, name, data }))
      .filter(event => event.data.requestId)
    const requestIds = new Set(traced.map(event => event.data.requestId))
    expect(requestIds.size).toBe(1)
    expect(stream.mock.calls[0]?.[0]).toMatchObject({ diagnosticRequestId: [...requestIds][0] })
    expect(traced.map(event => event.name)).toEqual(expect.arrayContaining([
      "request-created",
      "transport-start",
      "stream-event",
      "stream-complete",
    ]))
    expect(JSON.stringify(traced)).not.toContain("a".repeat(50))
    expect(renderCountAfterPhaseComplete).toBe(renderCountAfterTerminal)
    controller.destroy()
  })

  it("keeps muted previews visible while arrows navigate terminal stream rows", async () => {
    const test = harness()
    const listeners = new Map<string, (event: any) => void>()
    const stream = vi.fn(
      async (_input: unknown, handlers: { onEvent(event: any): void }, signal?: AbortSignal) => {
        const scope = {
          sessionId: "s",
          requestFamilyId: "f",
          anchorFingerprint: "anchor:1",
          pageContextVersion: 0,
          trieRevision: 1,
          phase: "fast-seed" as const,
        }
        handlers.onEvent({
          ...scope,
          event: { type: "candidate-start", candidateId: "seed", baseRevision: 1 },
        })
        handlers.onEvent({
          ...scope,
          event: { type: "append", candidateId: "seed", sequence: 1, text: "ready" },
        })
        handlers.onEvent({
          ...scope,
          event: { type: "terminal", candidateId: "seed", sequence: 2 },
        })
        handlers.onEvent({
          ...scope,
          phase: "branch-expand",
          event: { type: "fork", candidateId: "preview", parentCandidateId: "seed", forkOffset: 0 },
        })
        handlers.onEvent({
          ...scope,
          phase: "branch-expand",
          event: { type: "append", candidateId: "preview", sequence: 1, text: "drafting" },
        })
        await new Promise<void>(resolve =>
          signal?.addEventListener("abort", () => resolve(), { once: true }),
        )
      },
    )
    const controller = createCompletionController({
      adapters: [{ ...test.adapter, detect: () => true }],
      popup: test.popup,
      stream,
      eventSource: {
        addEventListener(type, listener) {
          listeners.set(type, listener)
        },
        removeEventListener(type) {
          listeners.delete(type)
        },
      },
      getActiveTarget: () => ({}) as EventTarget,
      pageUrl: "https://example.com/doc",
      pageTitle: "Doc",
      setTimer(callback) {
        callback()
        return 1
      },
      clearTimer: vi.fn(),
    })
    controller.start()
    await vi.waitFor(() =>
      expect(test.popup.show.mock.calls.at(-1)?.[0]).toHaveLength(2),
    )

    listeners.get("keydown")?.({
      key: "ArrowDown",
      preventDefault: vi.fn(),
    })

    const [visible, highlighted] = test.popup.show.mock.calls.at(-1) ?? []
    expect(visible).toHaveLength(2)
    expect(highlighted).toBe("seed")
    expect(toPopupRows(visible, highlighted)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "preview",
          selectable: false,
          generating: true,
          muted: true,
        }),
      ]),
    )
    controller.destroy()
  })

  it("keeps terminal seed and branch rows visible when stream transport rejects", async () => {
    const test = harness()
    let timerCount = 0
    const stream = vi.fn(
      async (_input: unknown, handlers: { onEvent(event: any): void }) => {
        const scope = {
          sessionId: "s",
          requestFamilyId: "f",
          anchorFingerprint: "anchor:1",
          pageContextVersion: 0,
          trieRevision: 1,
          phase: "fast-seed" as const,
        }
        handlers.onEvent({
          ...scope,
          event: { type: "candidate-start", candidateId: "seed", baseRevision: 1 },
        })
        handlers.onEvent({
          ...scope,
          event: { type: "append", candidateId: "seed", sequence: 1, text: "ready seed" },
        })
        handlers.onEvent({
          ...scope,
          event: { type: "terminal", candidateId: "seed", sequence: 2 },
        })
        handlers.onEvent({
          ...scope,
          phase: "branch-expand",
          event: { type: "fork", candidateId: "branch", parentCandidateId: "seed", forkOffset: 0 },
        })
        handlers.onEvent({
          ...scope,
          phase: "branch-expand",
          event: { type: "append", candidateId: "branch", sequence: 1, text: "ready branch" },
        })
        handlers.onEvent({
          ...scope,
          phase: "branch-expand",
          event: { type: "terminal", candidateId: "branch", sequence: 2 },
        })
        throw new Error("transport interrupted")
      },
    )
    const controller = createCompletionController({
      adapters: [{ ...test.adapter, detect: () => true }],
      popup: test.popup,
      stream,
      eventSource: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      getActiveTarget: () => ({}) as EventTarget,
      pageUrl: "https://example.com/doc",
      pageTitle: "Doc",
      setTimer(callback) {
        timerCount++
        if (timerCount === 1) callback()
        return timerCount
      },
      clearTimer: vi.fn(),
    })

    controller.start()
    const closeCountBeforeRejection = test.popup.close.mock.calls.length
    await vi.waitFor(() => expect(stream).toHaveBeenCalledOnce())
    await Promise.resolve()

    expect(test.popup.close).toHaveBeenCalledTimes(closeCountBeforeRejection)
    const visible = test.popup.show.mock.calls.at(-1)?.[0]
    expect(visible).toHaveLength(2)
    expect(visible).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "seed", selectable: true, generating: false }),
        expect.objectContaining({ id: "branch", selectable: true, generating: false }),
      ]),
    )
    controller.destroy()
  })

  it("does not resurrect an incomplete-only row after stream transport rejects", async () => {
    const test = harness()
    let timerCount = 0
    const stream = vi.fn(
      async (_input: unknown, handlers: { onEvent(event: any): void }) => {
        const scope = {
          sessionId: "s",
          requestFamilyId: "f",
          anchorFingerprint: "anchor:1",
          pageContextVersion: 0,
          trieRevision: 1,
          phase: "fast-seed" as const,
        }
        handlers.onEvent({
          ...scope,
          event: { type: "candidate-start", candidateId: "preview", baseRevision: 1 },
        })
        handlers.onEvent({
          ...scope,
          event: { type: "append", candidateId: "preview", sequence: 1, text: "draft" },
        })
        throw new Error("transport interrupted")
      },
    )
    const controller = createCompletionController({
      adapters: [{ ...test.adapter, detect: () => true }],
      popup: test.popup,
      stream,
      eventSource: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      getActiveTarget: () => ({}) as EventTarget,
      pageUrl: "https://example.com/doc",
      pageTitle: "Doc",
      setTimer(callback) {
        timerCount++
        if (timerCount === 1) callback()
        return timerCount
      },
      clearTimer: vi.fn(),
    })

    controller.start()
    await vi.waitFor(() => expect(test.popup.close.mock.calls.length).toBeGreaterThan(1))
    const renderedBeforeInput = test.popup.show.mock.calls.length
    test.editorListeners.forEach(listener =>
      listener({ type: "before-input", inputType: "insertText", data: "d", isComposing: false }),
    )
    test.setContext({
      before: "项目进入验证阶段d",
      after: "",
      blocks: ["当前段落"],
    })
    test.setFingerprint("anchor:typed")
    test.editorListeners.forEach(listener =>
      listener({ type: "input", inputType: "insertText", data: "d", isComposing: false }),
    )

    expect(test.popup.show).toHaveBeenCalledTimes(renderedBeforeInput)
    controller.destroy()
  })

  it("keeps pruned suffixes selectable when a branch-point replacement fails before its first event", async () => {
    const test = harness()
    let streamCall = 0
    const stream = vi.fn(
      async (_input: unknown, handlers: { onEvent(event: any): void }, signal?: AbortSignal) => {
        streamCall++
        if (streamCall === 2) throw new Error("replacement transport interrupted")
        const scope = {
          sessionId: "s",
          requestFamilyId: "first-family",
          anchorFingerprint: "anchor:1",
          pageContextVersion: 0,
          trieRevision: 1,
          phase: "fast-seed" as const,
        }
        handlers.onEvent({
          ...scope,
          event: { type: "candidate-start", candidateId: "seed", baseRevision: 1 },
        })
        handlers.onEvent({
          ...scope,
          event: { type: "append", candidateId: "seed", sequence: 1, text: "ab" },
        })
        handlers.onEvent({
          ...scope,
          event: { type: "terminal", candidateId: "seed", sequence: 2 },
        })
        handlers.onEvent({
          ...scope,
          phase: "branch-expand",
          event: { type: "fork", candidateId: "branch", parentCandidateId: "seed", forkOffset: 1 },
        })
        handlers.onEvent({
          ...scope,
          phase: "branch-expand",
          event: { type: "append", candidateId: "branch", sequence: 1, text: "c" },
        })
        handlers.onEvent({
          ...scope,
          phase: "branch-expand",
          event: { type: "terminal", candidateId: "branch", sequence: 2 },
        })
        await new Promise<void>(resolve =>
          signal?.addEventListener("abort", () => resolve(), { once: true }),
        )
      },
    )
    const controller = createCompletionController({
      adapters: [{ ...test.adapter, detect: () => true }],
      popup: test.popup,
      stream,
      eventSource: { addEventListener: vi.fn(), removeEventListener: vi.fn() },
      getActiveTarget: () => ({}) as EventTarget,
      pageUrl: "https://example.com/doc",
      pageTitle: "Doc",
      setTimer(callback) {
        callback()
        return 1
      },
      clearTimer: vi.fn(),
    })

    controller.start()
    await vi.waitFor(() =>
      expect(test.popup.show.mock.calls.at(-1)?.[0]).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: "seed", text: "ab" }),
          expect.objectContaining({ id: "branch", text: "ac" }),
        ]),
      ),
    )
    const renderCountBeforeInput = test.popup.show.mock.calls.length

    test.editorListeners.forEach(listener =>
      listener({ type: "before-input", inputType: "insertText", data: "a", isComposing: false }),
    )
    test.setContext({
      before: "项目进入验证阶段a",
      after: "",
      blocks: ["当前段落"],
    })
    test.setFingerprint("anchor:typed")
    test.editorListeners.forEach(listener =>
      listener({ type: "input", inputType: "insertText", data: "a", isComposing: false }),
    )

    await vi.waitFor(() => expect(stream).toHaveBeenCalledTimes(2))
    await vi.waitFor(() =>
      expect(test.popup.show.mock.calls.length).toBeGreaterThanOrEqual(renderCountBeforeInput + 2),
    )
    const visibleAfterFailure = test.popup.show.mock.calls.at(-1)?.[0] ?? []
    expect(visibleAfterFailure.map((candidate: { text: string }) => candidate.text)).toEqual(
      expect.arrayContaining(["b", "c"]),
    )
    expect(visibleAfterFailure.map((candidate: { text: string }) => candidate.text)).not.toEqual(
      expect.arrayContaining(["ab", "ac"]),
    )

    const suffix = visibleAfterFailure.find((candidate: { text: string }) => candidate.text === "b")
    controller.select(suffix.id)
    expect(test.inserted).toBe("b")
    controller.destroy()
  })

  it("waits 1000ms before requesting and renders every returned branch", async () => {
    const test = harness()
    test.controller.start()
    expect(test.timers.at(-1)?.delay).toBe(1_000)
    expect(test.complete).not.toHaveBeenCalled()

    test.timers.at(-1)?.callback()
    expect(test.popup.showLoading).toHaveBeenCalledWith(
      expect.objectContaining({ left: 10, top: 100 }),
      "正在分析文档结构",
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
      isSelectionCollapsed: () => true,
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

  it("consumes matching typing without requesting until the matched path ends", async () => {
    const test = harness()
    test.controller.start()
    test.timers.at(-1)?.callback()
    await vi.waitFor(() => expect(test.popup.show).toHaveBeenCalled())

    test.editorListeners.forEach(listener =>
      listener({ type: "before-input", inputType: "insertText", data: "项", isComposing: false }),
    )
    test.setContext({ before: "项目进入验证阶段项", after: "", blocks: ["当前段落"] })
    test.setFingerprint("anchor:typed-item")
    test.emit("selectionchange")
    test.editorListeners.forEach(listener =>
      listener({ type: "input", inputType: "insertText", data: "项", isComposing: false }),
    )

    expect(test.complete).toHaveBeenCalledTimes(1)
    expect(test.popup.show.mock.calls.at(-1)?.[0][0].text).toContain("目")

    const full = candidates[0]
    test.editorListeners.forEach(listener =>
      listener({
        type: "before-input",
        inputType: "insertText",
        data: full.slice(1),
        isComposing: false,
      }),
    )
    test.setContext({
      before: `项目进入验证阶段项${full.slice(1)}`,
      after: "",
      blocks: ["当前段落"],
    })
    test.setFingerprint("anchor:typed-leaf")
    test.editorListeners.forEach(listener =>
      listener({ type: "input", inputType: "insertText", data: full.slice(1), isComposing: false }),
    )
    await vi.waitFor(() => expect(test.complete).toHaveBeenCalledTimes(2))
  })

  it("treats typing over a non-collapsed selection as a mismatch", async () => {
    const test = harness()
    test.adapter.isSelectionCollapsed = () => false
    test.controller.start()
    test.timers.at(-1)?.callback()
    await vi.waitFor(() => expect(test.popup.show).toHaveBeenCalled())
    test.editorListeners.forEach(listener =>
      listener({ type: "before-input", inputType: "insertText", data: "项", isComposing: false }),
    )
    test.setContext({ before: "项目进入验证阶段项", after: "", blocks: ["当前段落"] })
    test.setFingerprint("anchor:replacement")
    test.editorListeners.forEach(listener =>
      listener({ type: "input", inputType: "insertText", data: "项", isComposing: false }),
    )
    expect(test.timers.at(-1)?.delay).toBe(1_000)
    expect(test.popup.close).toHaveBeenCalled()
  })

  it("does not let a canceled beforeinput block later caret movement", () => {
    const test = harness()
    test.controller.start()
    test.editorListeners.forEach(listener =>
      listener({
        type: "before-input",
        inputType: "insertText",
        data: "项",
        isComposing: false,
        defaultPrevented: true,
      }),
    )
    test.setFingerprint("anchor:after-cancel")
    test.emit("selectionchange")

    expect(test.timers.at(-1)?.delay).toBe(1_000)
    expect(test.timers).toHaveLength(2)
  })

  it("restarts the idle timer for mismatching input and consumes finalized IME once", async () => {
    const mismatch = harness()
    mismatch.controller.start()
    mismatch.timers.at(-1)?.callback()
    await vi.waitFor(() => expect(mismatch.popup.show).toHaveBeenCalled())
    mismatch.editorListeners.forEach(listener =>
      listener({ type: "before-input", inputType: "insertText", data: "错", isComposing: false }),
    )
    mismatch.setContext({ before: "项目进入验证阶段错", after: "", blocks: ["当前段落"] })
    mismatch.setFingerprint("anchor:mismatch")
    mismatch.editorListeners.forEach(listener =>
      listener({ type: "input", inputType: "insertText", data: "错", isComposing: false }),
    )
    expect(mismatch.timers.at(-1)?.delay).toBe(1_000)
    expect(mismatch.complete).toHaveBeenCalledTimes(1)

    const ime = harness()
    ime.controller.start()
    ime.timers.at(-1)?.callback()
    await vi.waitFor(() => expect(ime.popup.show).toHaveBeenCalled())
    ime.editorListeners.forEach(listener => listener({ type: "composition-start" }))
    ime.setContext({ before: "项目进入验证阶段项", after: "", blocks: ["当前段落"] })
    ime.setFingerprint("anchor:ime")
    ime.editorListeners.forEach(listener =>
      listener({
        type: "input",
        inputType: "insertCompositionText",
        data: "项",
        isComposing: true,
      }),
    )
    ime.editorListeners.forEach(listener => listener({ type: "composition-end" }))
    expect(ime.complete).toHaveBeenCalledTimes(1)
  })
})
