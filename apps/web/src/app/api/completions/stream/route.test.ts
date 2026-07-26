import { afterEach, describe, expect, it, vi } from "vitest"
import { encodeCompletionEvent } from "@browser-distill/shared"

const { open, runtime } = vi.hoisted(() => ({ open: vi.fn(), runtime: vi.fn() }))
vi.mock("@/server/runtime", () => ({ runtime }))

import { POST } from "./route"

const input = {
  pageUrl: "https://example.com/doc",
  pageTitle: "Release plan",
  before: "Next, ", after: "", blocks: [], committedText: "",
  anchorFingerprint: "anchor:1", revision: 2,
  sessionId: "session-1", requestFamilyId: "family-1", diagnosticRequestId: "trace-1", pageContextVersion: 3, trieRevision: 4,
  documentContext: {
    treeId: "tree", treeVersion: 1, activeNodeId: "active",
    initialDisclosure: { treeId: "tree", version: 1, nodes: [] },
    caretDisclosure: {
      treeId: "tree", version: 1, activeNodeId: "active", ancestors: [],
      active: { id: "active", childIds: [], domPath: [], tag: "p", attributes: {}, directText: "Next, ", stats: { childCount: 0, textChars: 6 } },
      precedingSiblings: [], followingSiblings: [], children: [], caret: { before: "Next, ", after: "" },
    },
    semanticSignature: { regionKey: "active", digest: "next", tokens: ["next"] }, recentEdits: [],
  },
}

describe("completion stream route", () => {
  afterEach(() => vi.clearAllMocks())

  it("returns validated NDJSON with extension CORS", async () => {
    const envelope = { sessionId: "session-1", requestFamilyId: "family-1", anchorFingerprint: "anchor:1", pageContextVersion: 3, trieRevision: 4, phase: "fast-seed" as const, event: { type: "phase-complete" as const, terminalCount: 1 } }
    open.mockImplementation(async function* () { yield envelope })
    runtime.mockReturnValue({ completionStreams: { open } })

    const response = await POST(new Request("http://127.0.0.1:3000/api/completions/stream", {
      method: "POST", headers: { Origin: "chrome-extension://abcdefghijklmnop" }, body: JSON.stringify(input),
    }))

    expect(response.status).toBe(200)
    expect(response.headers.get("Content-Type")).toContain("application/x-ndjson")
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("chrome-extension://abcdefghijklmnop")
    expect(await response.text()).toBe(encodeCompletionEvent(envelope))
  })

  it("rejects invalid requests and ordinary page origins before opening a stream", async () => {
    runtime.mockReturnValue({ completionStreams: { open } })
    const invalid = await POST(new Request("http://127.0.0.1:3000/api/completions/stream", { method: "POST", body: "{}" }))
    expect(invalid.status).toBe(400)
    const blocked = await POST(new Request("http://127.0.0.1:3000/api/completions/stream", {
      method: "POST", headers: { Origin: "https://attacker.example" }, body: JSON.stringify(input),
    }))
    expect(blocked.status).toBe(403)
    expect(open).not.toHaveBeenCalled()
  })
})
