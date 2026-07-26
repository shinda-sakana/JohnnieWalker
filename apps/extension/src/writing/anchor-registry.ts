import type { WritingAnchorDescriptor } from "@browser-distill/shared"

type TextNode = {
  data: string
  isConnected: boolean
  ownerDocument: unknown
  parentNode: unknown
  insertData(offset: number, text: string): void
}

type RootNode = {
  isConnected: boolean
  ownerDocument: unknown
  contains?(node: unknown): boolean
  dispatchEvent?(event: Event): boolean | void
}

type Bookmark = { node: TextNode; root: RootNode; offset: number }
type Frozen = Bookmark & {
  descriptor: WritingAnchorDescriptor
  textSnapshot: string
  consumed: boolean
}

export type WritingAnchorFailureReason =
  | "no-bookmark"
  | "node-detached"
  | "root-detached"
  | "document-changed"
  | "root-changed"
  | "text-changed"
  | "offset-invalid"
  | "consumed"
  | "not-found"

const identifier = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`

export function createWritingAnchorRegistry(options: { document: Document }) {
  const documentToken = identifier()
  const hashIds = new WeakMap<object, string>()
  const frozen = new Map<string, Frozen>()
  let lastBookmark: Bookmark | undefined

  const hashId = (node: object) => {
    const existing = hashIds.get(node)
    if (existing) return existing
    const created = identifier()
    hashIds.set(node, created)
    return created
  }

  const validateFrozen = (entry: Frozen): { ok: true; entry: Frozen } | { ok: false; reason: WritingAnchorFailureReason } => {
    if (entry.consumed) return { ok: false, reason: "consumed" }
    if (!entry.node.isConnected) return { ok: false, reason: "node-detached" }
    if (!entry.root.isConnected) return { ok: false, reason: "root-detached" }
    if (entry.node.ownerDocument !== options.document || entry.root.ownerDocument !== options.document)
      return { ok: false, reason: "document-changed" }
    if (entry.root.contains && !entry.root.contains(entry.node)) return { ok: false, reason: "root-changed" }
    if (entry.node.data !== entry.textSnapshot) return { ok: false, reason: "text-changed" }
    if (!Number.isInteger(entry.offset) || entry.offset < 0 || entry.offset > entry.node.data.length)
      return { ok: false, reason: "offset-invalid" }
    return { ok: true, entry }
  }

  return {
    observe(bookmark: Bookmark) {
      if (bookmark.node.ownerDocument !== options.document || bookmark.root.ownerDocument !== options.document) return false
      if (!bookmark.node.isConnected || !bookmark.root.isConnected) return false
      if (!Number.isInteger(bookmark.offset) || bookmark.offset < 0 || bookmark.offset > bookmark.node.data.length) return false
      lastBookmark = bookmark
      hashId(bookmark.node as object)
      return true
    },
    blur() {
      // Deliberately preserve the last valid bookmark while popup/side panel takes focus.
    },
    freeze(): { ok: true; anchor: WritingAnchorDescriptor } | { ok: false; reason: WritingAnchorFailureReason } {
      if (!lastBookmark) return { ok: false, reason: "no-bookmark" }
      const anchorId = identifier()
      const descriptor: WritingAnchorDescriptor = {
        anchorId,
        hashId: hashId(lastBookmark.node as object),
        offset: lastBookmark.offset,
        documentToken,
        capturedAt: Date.now(),
      }
      const entry: Frozen = {
        ...lastBookmark,
        descriptor,
        textSnapshot: lastBookmark.node.data,
        consumed: false,
      }
      const valid = validateFrozen(entry)
      if (!valid.ok) return valid
      frozen.set(anchorId, entry)
      return { ok: true, anchor: descriptor }
    },
    validate(anchorId: string): { ok: true } | { ok: false; reason: WritingAnchorFailureReason } {
      const entry = frozen.get(anchorId)
      if (!entry) return { ok: false, reason: "not-found" }
      const result = validateFrozen(entry)
      return result.ok ? { ok: true } : result
    },
    insert(anchorId: string, text: string): { ok: true } | { ok: false; reason: WritingAnchorFailureReason } {
      const entry = frozen.get(anchorId)
      if (!entry) return { ok: false, reason: "not-found" }
      const result = validateFrozen(entry)
      if (!result.ok) return result
      entry.node.insertData(entry.offset, text)
      entry.consumed = true
      const event = typeof InputEvent === "function"
        ? new InputEvent("input", { bubbles: true, inputType: "insertText", data: text })
        : new Event("input", { bubbles: true })
      entry.root.dispatchEvent?.(event)
      return { ok: true }
    },
  }
}

export type WritingAnchorRegistry = ReturnType<typeof createWritingAnchorRegistry>
