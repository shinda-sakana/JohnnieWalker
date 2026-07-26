import {
  splitCompletionAppendText,
  streamedCandidateSafetyCapCodePoints,
  type CompletionStreamEvent,
} from "@browser-distill/shared"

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
    const chunkLength = Array.from(chunk).length
    if (length + chunkLength > streamedCandidateSafetyCapCodePoints) {
      yield {
        type: "candidate-error",
        candidateId,
        message: `Seed exceeds ${streamedCandidateSafetyCapCodePoints} Unicode code points`,
      }
      return
    }
    length += chunkLength
    for (const text of splitCompletionAppendText(chunk))
      yield { type: "append", candidateId, sequence: ++sequence, text }
  }

  if (length === 0) {
    yield {
      type: "candidate-error",
      candidateId,
      message: "Seed must not be empty",
    }
    return
  }
  yield { type: "terminal", candidateId, sequence: ++sequence }
}
