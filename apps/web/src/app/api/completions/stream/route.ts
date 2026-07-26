import {
  completionStreamRequestSchema,
  encodeCompletionEvent,
} from "@browser-distill/shared"
import { NextResponse } from "next/server"
import { runtime } from "@/server/runtime"
import { appendCompletionDiagnostics } from "../../../../server/completion-diagnostic-log"
import { failure } from "../../_response"

const extensionOrigin = (request: Request) => {
  const origin = request.headers.get("origin")
  return origin?.startsWith("chrome-extension://") ? origin : origin ? undefined : null
}

const corsHeaders = (origin: string | null): Record<string, string> =>
  origin
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST,OPTIONS",
        Vary: "Origin",
      }
    : {}

export async function POST(request: Request) {
  const origin = extensionOrigin(request)
  if (origin === undefined)
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 })
  try {
    const input = completionStreamRequestSchema.parse(await request.json())
    const encoder = new TextEncoder()
    const output = runtime().completionStreams.open(input, request.signal)
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        try {
          for await (const envelope of output)
            controller.enqueue(encoder.encode(encodeCompletionEvent(envelope)))
          controller.close()
        } catch (error) {
          const cause = error instanceof Error ? error.cause : undefined
          try {
            appendCompletionDiagnostics([{
              category: "server",
              name: "route-stream-pump-failure",
              data: {
                errorName: error instanceof Error ? error.name : typeof error,
                message: error instanceof Error ? error.message : String(error),
                stack: error instanceof Error ? error.stack : undefined,
                cause: cause instanceof Error
                  ? { name: cause.name, message: cause.message, stack: cause.stack }
                  : cause,
              },
            }])
          } catch {}
          controller.error(error)
        }
      },
      async cancel() {
        await output.return?.(undefined)
      },
    })
    return new Response(stream, {
      headers: {
        ...corsHeaders(origin),
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-store",
      },
    })
  } catch (error) {
    const response = failure(error)
    for (const [name, value] of Object.entries(corsHeaders(origin)))
      response.headers.set(name, value)
    return response
  }
}

export async function OPTIONS(request: Request) {
  const origin = extensionOrigin(request)
  if (!origin) return NextResponse.json({ error: "Forbidden origin" }, { status: 403 })
  return new NextResponse(null, { status: 204, headers: corsHeaders(origin) })
}
