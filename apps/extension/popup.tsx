import { useEffect, useState } from "react"
import type { FeedbackPatch, KnowledgeCard } from "@browser-distill/shared"
import { api } from "./src/api"
import { captureCurrentDocument } from "./src/document-capture"
import { extractCurrentPage } from "./src/extract"
import { uploadSnapshot } from "./src/snapshot-upload"
import { Icon } from "./src/icon"
import {
  reconcilePreferenceSelection,
  selectablePreferenceSkills,
  togglePreferenceSkill,
  type PreferenceSkillOption,
} from "./src/preference-selection"
import iconUrl from "url:./assets/icon.png"
import "./style.css"

export default function Popup() {
  const [online, setOnline] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [cards, setCards] = useState<KnowledgeCard[]>([])
  const [distillRequirement, setDistillRequirement] = useState("")
  const [preferenceSkills, setPreferenceSkills] = useState<PreferenceSkillOption[]>([])
  const [selectedPreferenceSkillIds, setSelectedPreferenceSkillIds] = useState<string[]>([])
  const [skillsLoading, setSkillsLoading] = useState(true)
  const [skillsError, setSkillsError] = useState("")

  async function loadPreferenceSkills() {
    setSkillsLoading(true)
    setSkillsError("")
    try {
      const options = selectablePreferenceSkills((await api.skills()).skills)
      setPreferenceSkills(options)
      setSelectedPreferenceSkillIds(current => reconcilePreferenceSelection(current, options))
    } catch (cause) {
      setPreferenceSkills([])
      setSelectedPreferenceSkillIds([])
      setSkillsError(cause instanceof Error ? cause.message : "偏好选项加载失败")
    } finally {
      setSkillsLoading(false)
    }
  }

  useEffect(() => {
    api
      .health()
      .then(() => setOnline(true))
      .catch(() => setOnline(false))
    void loadPreferenceSkills()
  }, [])

  async function openPanel() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (tab.windowId !== undefined) await chrome.sidePanel.open({ windowId: tab.windowId })
  }

  async function distill() {
    setBusy(true)
    setError("")
    const requirement = distillRequirement.trim() || undefined
    try {
      const capture = await captureCurrentDocument()
      try {
        const session = await uploadSnapshot(capture, {
          distillRequirement: requirement,
          selectedPreferenceSkillIds,
        })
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
        const result = await api.distill({
          ...page,
          distillRequirement: requirement,
          selectedPreferenceSkillIds,
        })
        setCards(result.cards)
        void chrome.runtime.sendMessage({ type: "distill-complete", url: page.url }).catch(() => {})
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "蒸馏失败")
    } finally {
      setBusy(false)
    }
  }

  async function feedback(card: KnowledgeCard, patch: FeedbackPatch) {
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
        <fieldset className="preference-field" disabled={busy || skillsLoading}>
          <legend>
            偏好选项 <small>可为空 · 仅本次蒸馏</small>
          </legend>
          {skillsLoading ? (
            <p className="preference-state">正在加载偏好 Skills…</p>
          ) : preferenceSkills.length ? (
            <div className="preference-options">
              {preferenceSkills.map(skill => (
                <label key={skill.id}>
                  <input
                    type="checkbox"
                    checked={selectedPreferenceSkillIds.includes(skill.id)}
                    onChange={() =>
                      setSelectedPreferenceSkillIds(current =>
                        togglePreferenceSkill(current, skill.id),
                      )
                    }
                  />
                  <span>{skill.name}</span>
                </label>
              ))}
            </div>
          ) : (
            <p className="preference-state">暂无可用偏好 Skill，可直接无偏好蒸馏。</p>
          )}
          <div className="preference-meta">
            <small>已选 {selectedPreferenceSkillIds.length} 项</small>
            {selectedPreferenceSkillIds.length > 0 && (
              <button type="button" className="inline-button" onClick={() => setSelectedPreferenceSkillIds([])}>
                清空
              </button>
            )}
          </div>
          {skillsError && (
            <div className="preference-load-error" role="status">
              <span>偏好列表暂不可用，不影响无偏好蒸馏。</span>
              <button type="button" className="inline-button" onClick={() => void loadPreferenceSkills()}>
                重试
              </button>
            </div>
          )}
        </fieldset>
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
              编写文章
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
          </footer>
        </article>
      ))}
    </main>
  )
}
