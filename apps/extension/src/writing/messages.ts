import type { CompletionDocumentContext, WritingAnchorDescriptor } from "@browser-distill/shared"

export type WritingContentRequest =
  | { type: "writing-capture-anchor" }
  | { type: "writing-check-anchor"; anchorId: string }
  | { type: "writing-insert"; anchorId: string; text: string }

export type WritingCaptureResponse =
  | { ok: true; anchor: WritingAnchorDescriptor; documentContext: CompletionDocumentContext }
  | { ok: false; reason: string }

export const isWritingContentRequest = (value: unknown): value is WritingContentRequest => {
  if (!value || typeof value !== "object") return false
  const message = value as Record<string, unknown>
  return message.type === "writing-capture-anchor" ||
    (message.type === "writing-check-anchor" && typeof message.anchorId === "string") ||
    (message.type === "writing-insert" && typeof message.anchorId === "string" && typeof message.text === "string")
}
