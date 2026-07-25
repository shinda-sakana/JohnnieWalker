import { completionRequestSchema } from "@browser-distill/shared"
import { NextResponse } from "next/server"
import { runtime } from "@/server/runtime"
import { failure } from "../_response"

const extensionOrigin = (request: Request) => {
  const origin = request.headers.get("origin")
  return origin?.startsWith("chrome-extension://") ? origin : origin ? undefined : null
}

const headersFor = (origin: string | null) =>
  origin
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST,OPTIONS",
        Vary: "Origin",
      }
    : undefined

const forbidden = () => NextResponse.json({ error: "Forbidden origin" }, { status: 403 })

export async function POST(request: Request) {
  const origin = extensionOrigin(request)
  if (origin === undefined) return forbidden()
  try {
    return NextResponse.json(
      await runtime().completions.complete(completionRequestSchema.parse(await request.json())),
      { headers: headersFor(origin) },
    )
  } catch (error) {
    const response = failure(error)
    if (origin) {
      for (const [name, value] of Object.entries(headersFor(origin)!))
        response.headers.set(name, value)
    }
    return response
  }
}

export async function OPTIONS(request: Request) {
  const origin = extensionOrigin(request)
  if (!origin) return forbidden()
  return new NextResponse(null, { status: 204, headers: headersFor(origin) })
}
