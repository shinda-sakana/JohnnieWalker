import { NextResponse } from "next/server"
export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
}
export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: cors })
}
export function failure(error: unknown) {
  const message = error instanceof Error ? error.message : "Unexpected error"
  return json({ error: message }, message.includes("not found") ? 404 : 400)
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors })
}
