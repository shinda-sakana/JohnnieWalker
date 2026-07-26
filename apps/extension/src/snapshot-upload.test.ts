import { describe, expect, it, vi } from "vitest"
import { uploadSnapshot } from "./snapshot-upload"

describe("snapshot upload", () => {
  it("chunks data, retries a transient chunk failure, and completes", async () => {
    let chunkAttempts = 0
    let uploadedDocument: any
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/document-snapshots"))
        return new Response(JSON.stringify({ snapshotId: "snapshot-1", chunkSize: 10_000 }), {
          status: 200,
        })
      if (url.includes("/chunks/")) {
        chunkAttempts++
        if (chunkAttempts === 1) return new Response("retry", { status: 503 })
        uploadedDocument = JSON.parse(new TextDecoder().decode(init?.body as Uint8Array))
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }
      return new Response(JSON.stringify({ snapshotId: "snapshot-1", sessionId: "session-1" }), {
        status: 200,
      })
    })

    const result = await uploadSnapshot(
      {
        title: "Page",
        url: "https://example.com",
        metadata: {},
        root: { tag: "body", text: "Long enough content" },
      },
      {
        fetcher: fetcher as typeof fetch,
        baseUrl: "http://local/api",
        selectedPreferenceSkillIds: ["skill-2", "skill-1"],
        distillRequirement: "只关注安全边界",
      },
    )
    expect(result).toEqual({ snapshotId: "snapshot-1", sessionId: "session-1" })
    expect(chunkAttempts).toBeGreaterThan(1)
    expect(uploadedDocument.metadata.selectedPreferenceSkillIds).toEqual(["skill-2", "skill-1"])
    expect(uploadedDocument.metadata.userDistillRequirement).toBe("只关注安全边界")
    expect(fetcher.mock.calls.some(([url]) => String(url).endsWith("/complete"))).toBe(true)
  })
})
