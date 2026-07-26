export type EditorContext = {
  before: string
  after: string
  blocks: string[]
}

export type InsertionResult = { ok: true } | { ok: false; reason: string }

export type InputEditorChange = {
  type: "input" | "before-input"
  inputType?: string
  data?: string | null
  isComposing?: boolean
  defaultPrevented?: boolean
}

export type EditorChange =
  | InputEditorChange
  | { type: "selection" | "composition-start" | "composition-end" | "blur" }

export interface EditorAdapter {
  readonly id: string
  detect(target: EventTarget | null): boolean
  binding?(): EventTarget | undefined
  isSelectionCollapsed?(): boolean
  readContext(): EditorContext | undefined
  readPageStructure?(): PageStructure | undefined
  locateCaretNode?(): { domPath: number[]; offset: number } | undefined
  getCaretRect(): DOMRect | undefined
  fingerprint(): string | undefined
  insertText(text: string): InsertionResult
  verifyInsertion(text: string): boolean
  observe(listener: (change: EditorChange) => void): () => void
}
import type { PageStructure } from "./page-context"
