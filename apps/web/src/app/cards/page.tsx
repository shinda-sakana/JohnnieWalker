import { runtime } from "@/server/runtime"
import { CardExplorer } from "./card-explorer"

export const dynamic = "force-dynamic"

export default function Cards() {
  const db = runtime().db
  const cards = db.listCards().map(card => ({
    ...card,
    versions: db.listCardVersions(card.id),
    sources: db.listCardSources(card.id),
  }))
  return (
    <section className="page-stack">
      <header className="page-heading">
        <div>
          <span className="eyebrow">Knowledge library</span>
          <h1>知识卡片</h1>
          <p>由知识 Skills 持续提炼、合并和修订的长期知识库。</p>
        </div>
        <span className="page-count">{cards.length} 张卡片</span>
      </header>
      <CardExplorer initialCards={cards} />
    </section>
  )
}
