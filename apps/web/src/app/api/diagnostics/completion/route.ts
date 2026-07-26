import { appendCompletionDiagnostics } from "@/server/completion-diagnostic-log"

export async function POST(request: Request) {
  try {
    const body = await request.json() as { pageUrl?: unknown; tabId?: unknown; frameId?: unknown; entries?: unknown }
    if (!Array.isArray(body.entries) || body.entries.length > 200)
      return Response.json({ error: "Invalid diagnostic batch" }, { status: 400 })
    const entries = body.entries
      .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
      .filter(entry => typeof entry.category === "string" && typeof entry.name === "string")
      .map(entry => ({
        timestamp: typeof entry.timestamp === "number" ? entry.timestamp : Date.now(),
        category: String(entry.category).slice(0, 50),
        name: String(entry.name).slice(0, 100),
        data: entry.data,
        pageUrl: typeof body.pageUrl === "string" ? body.pageUrl.slice(0, 2_000) : undefined,
        tabId: typeof body.tabId === "number" ? body.tabId : undefined,
        frameId: typeof body.frameId === "number" ? body.frameId : undefined,
      }))
    appendCompletionDiagnostics(entries)
    return Response.json({ ok: true, count: entries.length })
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 })
  }
}
