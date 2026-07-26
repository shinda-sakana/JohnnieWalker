export type ExpansionParseEvent =
  | { type: "preview"; candidateIndex: number; text: string }
  | { type: "terminal"; candidateIndex: number; text: string }
  | { type: "candidate-error"; candidateIndex: number; message: string }

const maxLineBytes = 64 * 1024
const textPrefix = /^\s*\{\s*"text"\s*:\s*"/u
const encoder = new TextEncoder()

function encodedLength(buffer: string, segment: string): number {
  const separatelyEncoded = encoder.encode(buffer).byteLength + encoder.encode(segment).byteLength
  const bufferEnd = buffer.charCodeAt(buffer.length - 1)
  const segmentStart = segment.charCodeAt(0)
  return bufferEnd >= 0xd800 && bufferEnd <= 0xdbff && segmentStart >= 0xdc00 && segmentStart <= 0xdfff
    ? separatelyEncoded - 2
    : separatelyEncoded
}

function previewText(line: string): string | undefined {
  const prefix = textPrefix.exec(line)?.[0]
  if (!prefix) return undefined

  const raw = line.slice(prefix.length)
  let text = ""
  for (let index = 0; index < raw.length; index++) {
    const character = raw[index]
    if (character === '"') return text
    if (character !== "\\") {
      const next = raw.charCodeAt(index + 1)
      const code = raw.charCodeAt(index)
      if (code >= 0xd800 && code <= 0xdbff) {
        if (index + 1 >= raw.length || next < 0xdc00 || next > 0xdfff) return text
        text += character + raw[++index]
      } else {
        text += character
      }
      continue
    }

    const escape = raw[++index]
    if (!escape) return text
    const simpleEscapes: Record<string, string> = {
      '"': '"',
      "\\": "\\",
      "/": "/",
      b: "\b",
      f: "\f",
      n: "\n",
      r: "\r",
      t: "\t",
    }
    if (escape in simpleEscapes) {
      text += simpleEscapes[escape]
      continue
    }
    if (escape !== "u" || index + 4 >= raw.length) return text

    const hex = raw.slice(index + 1, index + 5)
    if (!/^[0-9a-f]{4}$/iu.test(hex)) return text
    const code = Number.parseInt(hex, 16)
    index += 4
    if (code >= 0xd800 && code <= 0xdbff) {
      if (raw.slice(index + 1, index + 3) !== "\\u" || index + 6 >= raw.length) return text
      const lowHex = raw.slice(index + 3, index + 7)
      if (!/^[0-9a-f]{4}$/iu.test(lowHex)) return text
      const low = Number.parseInt(lowHex, 16)
      if (low < 0xdc00 || low > 0xdfff) return text
      text += String.fromCharCode(code, low)
      index += 6
    } else {
      text += String.fromCharCode(code)
    }
  }
  return text
}

export async function* parseExpansionJsonl(chunks: AsyncIterable<string>): AsyncGenerator<ExpansionParseEvent> {
  let buffer = ""
  let candidateIndex = 0
  let lastPreview = ""
  let discardingOversizedLine = false

  for await (const chunk of chunks) {
    let offset = 0
    while (offset <= chunk.length) {
      const newline = chunk.indexOf("\n", offset)
      const hasNewline = newline !== -1
      const segment = chunk.slice(offset, hasNewline ? newline : chunk.length)

      if (discardingOversizedLine) {
        if (hasNewline) discardingOversizedLine = false
      } else if (encodedLength(buffer, segment) > maxLineBytes) {
        yield { type: "candidate-error", candidateIndex, message: "Expansion line exceeds 64 KiB" }
        candidateIndex++
        buffer = ""
        lastPreview = ""
        discardingOversizedLine = !hasNewline
      } else {
        buffer += segment
        if (hasNewline) {
          const rawLine = buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer
          buffer = ""
          try {
            const value = JSON.parse(rawLine) as { text?: unknown }
            if (typeof value.text !== "string" || value.text.length === 0) throw new Error("missing text")
            yield { type: "terminal", candidateIndex, text: value.text }
          } catch {
            yield { type: "candidate-error", candidateIndex, message: "Malformed or empty expansion line" }
          }
          candidateIndex++
          lastPreview = ""
        } else {
          const text = previewText(buffer)
          if (text && text !== lastPreview) {
            lastPreview = text
            yield { type: "preview", candidateIndex, text }
          }
        }
      }

      if (!hasNewline) break
      offset = newline + 1
    }
  }

  if (buffer) {
    yield { type: "candidate-error", candidateIndex, message: "Incomplete expansion line" }
  }
}
