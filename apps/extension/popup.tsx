import { useEffect, useState } from "react"
import type { KnowledgeCard } from "@browser-distill/shared"
import { api } from "./src/api"
import { captureCurrentDocument } from "./src/document-capture"
import { extractCurrentPage } from "./src/extract"
import { uploadSnapshot } from "./src/snapshot-upload"
import "./style.css"

export default function Popup() {
  const [online, setOnline] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [cards, setCards] = useState<KnowledgeCard[]>([])
  const [distillRequirement, setDistillRequirement] = useState("")

  useEffect(() => {
    api
      .health()
      .then(() => setOnline(true))
      .catch(() => setOnline(false))
  }, [])

  async function openPanel() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (tab.windowId !== undefined) await chrome.sidePanel.open({ windowId: tab.windowId })
  }

  async function distill() {
    void openPanel().catch(() => {})
    setBusy(true)
    setError("")
    const requirement = distillRequirement.trim() || undefined
    try {
      const capture = await captureCurrentDocument()
      try {
        const session = await uploadSnapshot(capture, { distillRequirement: requirement })
        void chrome.runtime
          .sendMessage({
            type: "distill-session-started",
            url: capture.url,
            sessionId: session.sessionId,
          })
          .catch(() => {})
      } catch (snapshotError) {
        if (!(snapshotError instanceof Error) || !snapshotError.message.includes("404"))
          throw snapshotError
        const page = await extractCurrentPage()
        const result = await api.distill({ ...page, distillRequirement: requirement })
        setCards(result.cards)
        void chrome.runtime.sendMessage({ type: "distill-complete", url: page.url }).catch(() => {})
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "蒸馏失败")
    } finally {
      setBusy(false)
    }
  }

  async function feedback(card: KnowledgeCard, patch: any) {
    if (!card.id) return
    const updated = (await api.feedback(card.id, patch)).card
    setCards(current => current.map(item => (item.id === updated.id ? updated : item)))
  }

  return (
    <main>
      <div className="top">
        <div>
          <b>Browser Distill</b>
          <small className={online ? "ok" : "bad"}>
            ● {online ? "本地服务在线" : "服务未连接"}
          </small>
        </div>
        <button
          className="link"
          onClick={() => chrome.tabs.create({ url: "http://127.0.0.1:3000/knowledge-skills" })}
        >
          管理台 →
        </button>
      </div>
      <section className="hero">
        <h1>网页蒸馏</h1>
        <p>从当前页面逐步探索并萃取高信号知识。</p>
        <label className="requirement-field">
          <span>
            蒸馏要求 <small>可选</small>
          </span>
          <textarea
            value={distillRequirement}
            maxLength={2_000}
            rows={4}
            disabled={busy}
            onChange={event => setDistillRequirement(event.target.value)}
            placeholder="例如：重点提取实现细节，并更新已有的安全设计 Skill"
          />
          <small className="character-count">{distillRequirement.length}/2000</small>
        </label>
        <div className="panel-actions">
          <button className="primary" disabled={busy || !online} onClick={distill}>
            {busy ? "正在创建快照…" : "开始蒸馏"}
          </button>
          <button className="panel-button" onClick={openPanel}>
            打开知识侧边栏
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </section>
      {cards.map(card => (
        <article key={card.id}>
          <h2>{card.title}</h2>
          <p>{card.summary}</p>
          <ul>
            {card.keyPoints.map(point => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <div>
            {card.tags.map(tag => (
              <span key={tag}>#{tag}</span>
            ))}
          </div>
          <footer>
            <button
              className={card.favorite ? "active" : ""}
              onClick={() => feedback(card, { favorite: !card.favorite })}
            >
              ☆ 收藏
            </button>
            <button
              className={card.preference === "like" ? "active" : ""}
              onClick={() =>
                feedback(card, { preference: card.preference === "like" ? null : "like" })
              }
            >
              👍
            </button>
            <button
              className={card.preference === "dislike" ? "active" : ""}
              onClick={() =>
                feedback(card, { preference: card.preference === "dislike" ? null : "dislike" })
              }
            >
              👎
            </button>
          </footer>
        </article>
      ))}
    </main>
  )
}
