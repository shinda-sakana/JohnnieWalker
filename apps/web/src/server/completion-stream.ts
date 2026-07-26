import type { CompletionStreamEvent } from "@browser-distill/shared"

const unsupportedControl = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u

export async function* normalizeSeedStream(
  chunks: AsyncIterable<string>,
  candidateId: string,
  baseRevision: number,
): AsyncGenerator<CompletionStreamEvent> {
  yield { type: "candidate-start", candidateId, baseRevision }
  let sequence = 0
  let length = 0

  for await (const chunk of chunks) {
    if (!chunk) continue
    if (unsupportedControl.test(chunk)) {
      yield { type: "candidate-error", candidateId, message: "Seed contains unsupported control characters" }
      return
    }
    const remaining = 100 - length
    if (remaining <= 0) break
    const text = Array.from(chunk).slice(0, remaining).join("")
    if (!text) continue
    length += Array.from(text).length
    yield { type: "append", candidateId, sequence: ++sequence, text }
  }

  if (length < 50) {
    yield {
      type: "candidate-error",
      candidateId,
      message: `Seed must contain 50 to 100 Unicode code points; received ${length}`,
    }
    return
  }
  yield { type: "terminal", candidateId, sequence: ++sequence }
}
