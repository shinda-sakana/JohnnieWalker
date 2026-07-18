import { runtime } from "@/server/runtime"
export const dynamic = "force-dynamic"
export default function Home() {
  const { db } = runtime()
  const cards = db.listCards(),
    skills = db.listSkills()
  return (
    <>
      <section className="hero">
        <p className="status">● 本地服务运行中</p>
        <h1>把网页噪音，蒸馏成知识。</h1>
        <p className="muted">
          Chrome 扩展负责读取当前页面，DeepSeek 将内容转化为与你兴趣匹配的知识卡片。
        </p>
      </section>
      <div className="grid">
        <div className="panel">
          <b>知识卡片</b>
          <h2>{cards.length}</h2>
        </div>
        <div className="panel">
          <b>收藏</b>
          <h2>{cards.filter(c => c.favorite).length}</h2>
        </div>
        <div className="panel">
          <b>启用 Skills</b>
          <h2>{skills.filter(s => s.enabled).length}</h2>
        </div>
      </div>
    </>
  )
}
