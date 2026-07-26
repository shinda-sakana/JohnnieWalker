import type { EditorAdapter, EditorChange, EditorContext, InsertionResult } from "./editor"

type NativeControl = EventTarget & {
  tagName: string
  type?: string
  autocomplete?: string
  value: string
  selectionStart: number | null
  selectionEnd: number | null
  setRangeText(text: string, start: number, end: number, mode?: SelectionMode): void
  closest?(selector: string): unknown
  getBoundingClientRect(): DOMRect
}

const allowedInputTypes = new Set(["", "text", "search", "email", "url", "tel"])
const sensitive = (target: NativeControl) =>
  target.closest?.('[data-sensitive="true"],[data-private="true"],[aria-label*="card" i]') ||
  target.autocomplete?.toLowerCase().includes("cc-")

const objectIds = new WeakMap<object, number>()
let nextObjectId = 1
const objectId = (value: object) => {
  const existing = objectIds.get(value)
  if (existing) return existing
  const id = nextObjectId++
  objectIds.set(value, id)
  return id
}

const truncateContractString = (value: string, limit: number) => value.slice(0, limit)

export function nearbyBlocks(text: string, caretOffset: number, limit = 5) {
  const lines = text.split(/\n+/)
  const caretLine = text.slice(0, caretOffset).split(/\n+/).length - 1
  const start = Math.max(0, Math.min(caretLine - Math.floor(limit / 2), lines.length - limit))
  return lines
    .slice(start, start + limit)
    .map(value => truncateContractString(value.trim(), 4_000))
    .filter(Boolean)
}

export function createNativeControlAdapter(
  options: { createInputEvent?: () => Event; domPathFor?: (node: unknown) => number[] | undefined } = {},
): EditorAdapter {
  let control: NativeControl | undefined
  let insertedText = ""
  const createInputEvent =
    options.createInputEvent ??
    (() => new InputEvent("input", { bubbles: true, inputType: "insertText" }))

  return {
    id: "native-control",
    detect(target) {
      const candidate = target as NativeControl | null
      if (!candidate || typeof candidate.tagName !== "string") return false
      const tag = candidate.tagName.toUpperCase()
      if (tag === "INPUT" && !allowedInputTypes.has((candidate.type ?? "").toLowerCase()))
        return false
      if (tag !== "INPUT" && tag !== "TEXTAREA") return false
      if (sensitive(candidate)) return false
      control = candidate
      return true
    },
    binding: () => control,
    isSelectionCollapsed: () =>
      Boolean(
        control &&
          control.selectionStart !== null &&
          control.selectionEnd !== null &&
          control.selectionStart === control.selectionEnd,
      ),
    readContext(): EditorContext | undefined {
      if (!control || control.selectionStart === null || control.selectionEnd === null) return
      return {
        before: control.value.slice(0, control.selectionStart).slice(-12_000),
        after: control.value.slice(control.selectionEnd, control.value.length).slice(0, 12_000),
        blocks: nearbyBlocks(control.value, control.selectionStart),
      }
    },
    readPageStructure() {
      if (!control || control.selectionStart === null || control.selectionEnd === null) return
      const pageTitle = typeof document === "undefined" ? "Document" : document.title
      const id = `native:${objectId(control)}`
      return {
        pageTitle,
        activeNodeId: id,
        caretBefore: control.value.slice(0, control.selectionStart).slice(-4_000),
        caretAfter: control.value.slice(control.selectionEnd).slice(0, 2_000),
        nodes: [{ id, path: [pageTitle, "Editor"], text: control.value.slice(0, 8_000) }],
      }
    },
    locateCaretNode() {
      if (!control) return
      const domPath = options.domPathFor?.(control)
      return domPath ? { domPath, offset: 0 } : undefined
    },
    getCaretRect() {
      return control?.getBoundingClientRect()
    },
    fingerprint() {
      if (!control || control.selectionStart === null || control.selectionEnd === null) return
      const start = control.selectionStart
      return `${objectId(control)}:${start}:${control.selectionEnd}:${control.value.slice(Math.max(0, start - 32), start + 32)}`
    },
    insertText(text): InsertionResult {
      if (!control || control.selectionStart === null || control.selectionEnd === null)
        return { ok: false, reason: "Native selection is unavailable" }
      control.setRangeText(text, control.selectionStart, control.selectionEnd, "end")
      insertedText = text
      control.dispatchEvent(createInputEvent())
      return { ok: true }
    },
    verifyInsertion(text) {
      if (!control || text !== insertedText || control.selectionStart === null) return false
      return control.value.slice(0, control.selectionStart).endsWith(text)
    },
    observe(listener) {
      if (!control) return () => undefined
      const entries = ["beforeinput", "input", "select", "compositionstart", "compositionend", "blur"] as const
      const registrations = entries.map(eventName => {
        const handler = (event: Event) => {
          if (eventName === "beforeinput" || eventName === "input") {
            const input = event as InputEvent
            listener({
              type: eventName === "beforeinput" ? "before-input" : "input",
              inputType: input.inputType,
              data: input.data,
              isComposing: input.isComposing,
              defaultPrevented: input.defaultPrevented,
            })
            return
          }
          const types = {
            select: "selection",
            compositionstart: "composition-start",
            compositionend: "composition-end",
            blur: "blur",
          } as const
          listener({ type: types[eventName] })
        }
        control!.addEventListener(eventName, handler)
        return [eventName, handler] as const
      })
      return () =>
        registrations.forEach(([eventName, handler]) =>
          control?.removeEventListener(eventName, handler),
        )
    },
  }
}

export type ContentEditableOptions = {
  document?: Document
  rootSelectors?: string[]
  domPathFor?: (node: Node) => number[] | undefined
}

export function createContentEditableAdapter(options: ContentEditableOptions = {}): EditorAdapter {
  const documentObject = options.document ?? (typeof document === "undefined" ? undefined : document)
  let root: HTMLElement | undefined
  let lastInserted = ""

  const selectionRange = () => {
    const selection = documentObject?.getSelection()
    if (!selection?.rangeCount || !root?.contains(selection.anchorNode)) return
    return selection.getRangeAt(0)
  }

  const context = (): EditorContext | undefined => {
    const range = selectionRange()
    if (!range || !root) return
    const beforeRange = range.cloneRange()
    beforeRange.selectNodeContents(root)
    beforeRange.setEnd(range.startContainer, range.startOffset)
    const afterRange = range.cloneRange()
    afterRange.selectNodeContents(root)
    afterRange.setStart(range.endContainer, range.endOffset)
    const fullText = root.innerText || root.textContent || ""
    const caretOffset = beforeRange.toString().length
    return {
      before: beforeRange.toString().slice(-12_000),
      after: afterRange.toString().slice(0, 12_000),
      blocks: nearbyBlocks(fullText, caretOffset),
    }
  }

  return {
    id: "contenteditable",
    detect(target) {
      const element = target as HTMLElement | null
      const candidate =
        options.rootSelectors
          ?.map(selector => element?.closest?.(selector))
          .find(Boolean) ??
        element?.closest?.('[contenteditable]:not([contenteditable="false"])') ??
        (element?.isContentEditable ? element : null)
      if (!(candidate instanceof HTMLElement)) return false
      if (candidate.closest('[data-sensitive="true"],[data-private="true"]')) return false
      root = candidate
      return true
    },
    binding: () => root,
    isSelectionCollapsed: () => Boolean(selectionRange()?.collapsed),
    readContext: context,
    readPageStructure() {
      if (!root) return
      const pageTitle = documentObject?.title ?? "Document"
      const elements = root.children.length
        ? Array.from(root.children).filter((child): child is HTMLElement => child instanceof HTMLElement)
        : [root]
      const nodes = elements.map((element, index) => {
        const text = (element.innerText || element.textContent || "").slice(0, 8_000)
        const stable =
          element.id ||
          element.dataset.blockId ||
          element.dataset.nodeId ||
          `${objectId(root!)}:${index}`
        return {
          id: `contenteditable:${stable}`,
          path: [pageTitle, text.trim().slice(0, 80) || `Block ${index + 1}`],
          text,
        }
      })
      const range = selectionRange()
      const activeElement =
        range?.startContainer instanceof Element
          ? range.startContainer
          : range?.startContainer.parentElement
      const activeIndex = Math.max(
        0,
        elements.findIndex(
          element =>
            element === activeElement || Boolean(activeElement && element.contains(activeElement)),
        ),
      )
      const value = context()
      return {
        pageTitle,
        nodes,
        activeNodeId: nodes[activeIndex]?.id,
        caretBefore: value?.before.slice(-4_000) ?? "",
        caretAfter: value?.after.slice(0, 2_000) ?? "",
      }
    },
    locateCaretNode() {
      const range = selectionRange()
      if (!range) return
      const domPath = options.domPathFor?.(range.startContainer)
      if (!domPath) return
      const offset = range.startContainer.nodeType === Node.TEXT_NODE
        ? Array.from(range.startContainer.nodeValue?.slice(0, range.startOffset) ?? "").length
        : 0
      return { domPath, offset }
    },
    getCaretRect() {
      const range = selectionRange()
      const rectangle = range?.getBoundingClientRect()
      return rectangle && (rectangle.width || rectangle.height)
        ? rectangle
        : root?.getBoundingClientRect()
    },
    fingerprint() {
      const range = selectionRange()
      const value = context()
      if (!range || !value) return
      return `${objectId(root!)}:${range.startOffset}:${range.endOffset}:${value.before.slice(-32)}:${value.after.slice(0, 32)}`
    },
    insertText(text) {
      const range = selectionRange()
      if (!range || !documentObject) return { ok: false, reason: "Editable selection is unavailable" }
      if (documentObject.execCommand?.("insertText", false, text)) {
        lastInserted = text
        return { ok: true }
      }
      range.deleteContents()
      const inserted = documentObject.createTextNode(text)
      range.insertNode(inserted)
      range.setStartAfter(inserted)
      range.collapse(true)
      const selection = documentObject.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      root?.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }))
      lastInserted = text
      return { ok: true }
    },
    verifyInsertion(text) {
      return text === lastInserted && Boolean(context()?.before.endsWith(text))
    },
    observe(listener) {
      if (!root || !documentObject) return () => undefined
      const registrations: Array<[EventTarget, string, EventListener]> = [
        [root, "beforeinput", event => {
          const input = event as InputEvent
          listener({
            type: "before-input",
            inputType: input.inputType,
            data: input.data,
            isComposing: input.isComposing,
            defaultPrevented: input.defaultPrevented,
          })
        }],
        [root, "input", event => {
          const input = event as InputEvent
          listener({
            type: "input",
            inputType: input.inputType,
            data: input.data,
            isComposing: input.isComposing,
            defaultPrevented: input.defaultPrevented,
          })
        }],
        [root, "compositionstart", () => listener({ type: "composition-start" })],
        [root, "compositionend", () => listener({ type: "composition-end" })],
        [root, "blur", () => listener({ type: "blur" })],
        [documentObject, "selectionchange", () => listener({ type: "selection" })],
      ]
      registrations.forEach(([target, eventName, handler]) =>
        target.addEventListener(eventName, handler),
      )
      return () =>
        registrations.forEach(([target, eventName, handler]) =>
          target.removeEventListener(eventName, handler),
        )
    },
  }
}
