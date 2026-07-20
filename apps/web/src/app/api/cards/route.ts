import { runtime } from "@/server/runtime"
import { json, OPTIONS } from "../_response"
export { OPTIONS }
export function GET() {
  const db = runtime().db
  return json({
    cards: db.listCards().map(card => ({
      ...card,
      versions: db.listCardVersions(card.id),
      sources: db.listCardSources(card.id),
    })),
  })
}
