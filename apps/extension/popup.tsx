import { useEffect, useState } from "react"
import type { KnowledgeCard } from "@browser-distill/shared"
import { api } from "./src/api"
import { captureCurrentDocument } from "./src/document-capture"
import { extractCurrentPage } from "./src/extract"
import { uploadSnapshot } from "./src/snapshot-upload"
import { Icon } from "./src/icon"
import iconUrl from "url:./assets/icon.png"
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
        if (!(snapshotError instanceof Error) || !snapshotError.message.includes("404")) {
          throw snapshotError
        }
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

  async function feedback(card: KnowledgeCard, patch: Record<string, unknown>) {
    if (!card.id) return
    const updated = (await api.feedback(card.id, patch)).card
    setCards(current => current.map(item => (item.id === updated.id ? updated : item)))
  }

  return (
    <main className="popup-shell">
      <header className="popup-header">
        <div className="identity">
          <img className="brand-mark" src={iconUrl} alt="" />
          <div>
            <b>JohnnieWalker</b>
            <span className={`service-state ${online ? "ok" : "bad"}`}>
              <i aria-hidden="true" />
              {online ? "本地服务在线" : "服务未连接"}
            </span>
          </div>
        </div>
        <button
          className="text-button"
          onClick={() => chrome.tabs.create({ url: "http://127.0.0.1:3000/knowledge-skills" })}
        >
          <span className="icon-label">
            <Icon name="settings" />
            管理后台
          </span>
        </button>
      </header>

      <section className="distill-form">
        <span className="eyebrow">Current page</span>
        <h1>蒸馏此页面</h1>
        <p>探索当前可见内容，并将高信号知识更新到该域名的 Skills。</p>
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
            <span className="icon-label">
              <Icon name="distill" />
              {busy ? "正在创建快照…" : "开始蒸馏"}
            </span>
          </button>
          <button className="secondary" onClick={openPanel}>
            <span className="icon-label">
              <Icon name="panel" />
              打开知识侧边栏
            </span>
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>

      {cards.length > 0 && <div className="result-heading">本次知识卡片</div>}
      {cards.map(card => (
        <article className="knowledge-card" key={card.id}>
          <h2>{card.title}</h2>
          <p>{card.summary}</p>
          <ul>
            {card.keyPoints.map(point => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <div className="tags">
            {card.tags.map(tag => (
              <span key={tag}>#{tag}</span>
            ))}
          </div>
          <footer>
            <button
              className={`icon-only ${card.favorite ? "active" : ""}`}
              aria-label={card.favorite ? "取消收藏" : "收藏"}
              title={card.favorite ? "取消收藏" : "收藏"}
              aria-pressed={card.favorite}
              onClick={() => feedback(card, { favorite: !card.favorite })}
            >
              <Icon name="favorite" />
            </button>
            <button
              className={`icon-only ${card.preference === "like" ? "active" : ""}`}
              aria-label={card.preference === "like" ? "取消点赞" : "点赞"}
              title={card.preference === "like" ? "取消点赞" : "点赞"}
              aria-pressed={card.preference === "like"}
              onClick={() =>
                feedback(card, { preference: card.preference === "like" ? null : "like" })
              }
            >
              <Icon name="like" />
            </button>
            <button
              className={`icon-only ${card.preference === "dislike" ? "active" : ""}`}
              aria-label={card.preference === "dislike" ? "取消点踩" : "点踩"}
              title={card.preference === "dislike" ? "取消点踩" : "点踩"}
              aria-pressed={card.preference === "dislike"}
              onClick={() =>
                feedback(card, { preference: card.preference === "dislike" ? null : "dislike" })
              }
            >
              <Icon name="dislike" />
            </button>
          </footer>
        </article>
      ))}
    </main>
  )
}
