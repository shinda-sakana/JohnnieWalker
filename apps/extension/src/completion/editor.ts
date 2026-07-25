export type EditorContext = {
  before: string
  after: string
  blocks: string[]
}

export type InsertionResult = { ok: true } | { ok: false; reason: string }

export type EditorChange = {
  type: "input" | "selection" | "composition-start" | "composition-end" | "blur"
}

export interface EditorAdapter {
  readonly id: string
  detect(target: EventTarget | null): boolean
  binding?(): EventTarget | undefined
  readContext(): EditorContext | undefined
  getCaretRect(): DOMRect | undefined
  fingerprint(): string | undefined
  insertText(text: string): InsertionResult
  verifyInsertion(text: string): boolean
  observe(listener: (change: EditorChange) => void): () => void
}
