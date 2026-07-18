import { json, OPTIONS } from "../_response"
export { OPTIONS }
export function GET() {
  return json({
    ok: true,
    service: "browser-distill",
    modelConfigured: Boolean(process.env.DEEPSEEK_API_KEY),
  })
}
