type CursorPayload = {
  snapshotId: string
  operation: "children" | "content" | "inspect"
  nodeId: string
  offset: number
}

function encodeBytes(bytes: Uint8Array) {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function decodeBytes(value: string) {
  const base64 = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=")
  const binary = atob(base64)
  return Uint8Array.from(binary, character => character.charCodeAt(0))
}

async function sign(value: string, secret: string) {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)))
}

function equal(left: Uint8Array, right: Uint8Array) {
  if (left.length !== right.length) return false
  let difference = 0
  for (let index = 0; index < left.length; index++) difference |= left[index] ^ right[index]
  return difference === 0
}

export async function encodeCursor(payload: CursorPayload, secret: string) {
  const body = encodeBytes(new TextEncoder().encode(JSON.stringify(payload)))
  return `${body}.${encodeBytes(await sign(body, secret))}`
}

export async function decodeCursor(
  cursor: string,
  secret: string,
  expected: Pick<CursorPayload, "snapshotId" | "operation" | "nodeId">,
) {
  const [body, signature, extra] = cursor.split(".")
  if (!body || !signature || extra || !equal(decodeBytes(signature), await sign(body, secret)))
    throw new Error("Invalid cursor")
  let payload: CursorPayload
  try {
    payload = JSON.parse(new TextDecoder().decode(decodeBytes(body)))
  } catch {
    throw new Error("Invalid cursor")
  }
  if (
    payload.snapshotId !== expected.snapshotId ||
    payload.operation !== expected.operation ||
    payload.nodeId !== expected.nodeId
  )
    throw new Error("Invalid cursor scope")
  if (!Number.isInteger(payload.offset) || payload.offset < 0) throw new Error("Invalid cursor")
  return payload
}
