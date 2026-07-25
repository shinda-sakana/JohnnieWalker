import { afterEach, describe, expect, it, vi } from "vitest"

const { complete, runtime } = vi.hoisted(() => ({
  complete: vi.fn(),
  runtime: vi.fn(),
}))
vi.mock("@/server/runtime", () => ({ runtime }))

import { OPTIONS, POST } from "./route"

const request = {
  pageUrl: "https://example.com/doc",
  pageTitle: "Example",
  before: "项目进入验证阶段",
  after: "",
  blocks: ["项目进入验证阶段"],
  committedText: "",
  anchorFingerprint: "editor:1",
  revision: 2,
}

describe("completion route", () => {
  afterEach(() => vi.clearAllMocks())

  it("validates and forwards a completion request", async () => {
    complete.mockResolvedValue({
      candidates: [],
      knowledgeUsed: false,
      sources: [],
      anchorFingerprint: "editor:1",
      revision: 2,
    })
    runtime.mockReturnValue({ completions: { complete } })

    const response = await POST(
      new Request("http://127.0.0.1:3000/api/completions", {
        method: "POST",
        body: JSON.stringify(request),
      }),
    )

    expect(response.status).toBe(200)
    expect(complete).toHaveBeenCalledWith(request)
  })

  it("rejects oversized caret context before calling the service", async () => {
    runtime.mockReturnValue({ completions: { complete } })
    const response = await POST(
      new Request("http://127.0.0.1:3000/api/completions", {
        method: "POST",
        body: JSON.stringify({ ...request, before: "x".repeat(12_001) }),
      }),
    )

    expect(response.status).toBe(400)
    expect(complete).not.toHaveBeenCalled()
  })

  it("rejects page origins and allows extension origins", async () => {
    runtime.mockReturnValue({ completions: { complete } })
    const blocked = await POST(
      new Request("http://127.0.0.1:3000/api/completions", {
        method: "POST",
        headers: { Origin: "https://attacker.example" },
        body: JSON.stringify(request),
      }),
    )
    expect(blocked.status).toBe(403)
    expect(complete).not.toHaveBeenCalled()

    complete.mockResolvedValue({ candidates: [], knowledgeUsed: false, sources: [], anchorFingerprint: "editor:1", revision: 2 })
    const allowed = await POST(
      new Request("http://127.0.0.1:3000/api/completions", {
        method: "POST",
        headers: { Origin: "chrome-extension://abcdefghijklmnop" },
        body: JSON.stringify(request),
      }),
    )
    expect(allowed.status).toBe(200)
    expect(allowed.headers.get("Access-Control-Allow-Origin")).toBe(
      "chrome-extension://abcdefghijklmnop",
    )
  })

  it("does not grant preflight access to ordinary websites", async () => {
    const response = await OPTIONS(
      new Request("http://127.0.0.1:3000/api/completions", {
        method: "OPTIONS",
        headers: { Origin: "https://attacker.example" },
      }),
    )
    expect(response.status).toBe(403)
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull()
  })
})
