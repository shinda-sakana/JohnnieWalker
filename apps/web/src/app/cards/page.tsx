import { runtime } from "@/server/runtime"

export const dynamic = "force-dynamic"

export default function Cards() {
  const cards = runtime().db.listCards()

  return (
    <section className="page-stack">
      <header className="page-heading">
        <div>
          <span className="eyebrow">Knowledge library</span>
          <h1>知识卡片</h1>
          <p>来自网页蒸馏的结构化结论，按内容长度自然排列。</p>
        </div>
        <span className="page-count">{cards.length} 张卡片</span>
      </header>

      {cards.length ? (
        <div className="knowledge-masonry">
          {cards.map(card => (
            <article className="knowledge-card" key={card.id}>
              <header>
                <h2>{card.title}</h2>
                {card.favorite && <span className="favorite-label">已收藏</span>}
              </header>
              <p className="card-summary">{card.summary}</p>
              {card.keyPoints.length > 0 && (
                <section className="card-points">
                  <h3>关键要点</h3>
                  <ul>
                    {card.keyPoints.map(point => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                </section>
              )}
              <footer>
                <div className="card-tags">
                  {card.tags.map(tag => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
                {card.preference && (
                  <span className="preference-label">
                    {card.preference === "like" ? "有帮助" : "需改进"}
                  </span>
                )}
              </footer>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <strong>知识库还是空的</strong>
          <p>从浏览器扩展开始第一次蒸馏，卡片会自动出现在这里。</p>
        </div>
      )}
    </section>
  )
}
