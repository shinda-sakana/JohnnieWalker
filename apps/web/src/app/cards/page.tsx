import { runtime } from "@/server/runtime"
export const dynamic = "force-dynamic"
export default function Cards() {
  const cards = runtime().db.listCards()
  return (
    <>
      <h1>知识卡片</h1>
      <p className="muted">来自网页蒸馏的结构化知识。</p>
      <div className="grid">
        {cards.map(c => (
          <article className="card" key={c.id}>
            <h2>{c.title}</h2>
            <p>{c.summary}</p>
            <ul>
              {c.keyPoints.map(p => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <div>
              {c.tags.map(t => (
                <span className="tag" key={t}>
                  {t}
                </span>
              ))}
            </div>
            <p className="muted">
              {c.favorite ? "★ 已收藏" : ""} {c.preference ?? ""}
            </p>
          </article>
        ))}
        {!cards.length && <p className="muted">尚无卡片，请从扩展开始第一次蒸馏。</p>}
      </div>
    </>
  )
}
