import { useEffect, useState } from "react"
import { api, type DistillSession, type DomainSkillPreview } from "./api"
import { sessionStatusView } from "./session-status"
import { Icon } from "./icon"
import "./sidepanel.css"

export default function SidePanel() {
  const [domain, setDomain] = useState("")
  const [skills, setSkills] = useState<DomainSkillPreview[]>([])
  const [selected, setSelected] = useState("")
  const [mode, setMode] = useState<"diff" | "document">("diff")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [sessionId, setSessionId] = useState("")
  const [session, setSession] = useState<DistillSession>()

  async function refresh(url?: string) {
    setLoading(true)
    setError("")
    try {
      if (!url) {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
        url = tab.url
      }
      if (!url || !/^https?:/.test(url)) {
        setDomain("")
        setSkills([])
        return
      }
      const result = await api.domainSkills(url)
      setDomain(result.domain)
      setSkills(result.skills)
      setSelected(current =>
        result.skills.some(item => item.id === current) ? current : (result.skills[0]?.id ?? ""),
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "加载失败")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
    const activated = () => void refresh()
    const updated = (_: number, change: { url?: string }, tab: chrome.tabs.Tab) => {
      if (change.url && tab.active) void refresh(change.url)
    }
    const message = (value: any) => {
      if (value?.type === "distill-session-started") {
        setSessionId(value.sessionId)
        setSession({ status: "queued", phase: "Queued", toolCalls: 0, characters: 0 })
      }
      if (value?.type === "distill-complete") void refresh(value.url)
    }
    chrome.tabs.onActivated.addListener(activated)
    chrome.tabs.onUpdated.addListener(updated)
    chrome.runtime.onMessage.addListener(message)
    return () => {
      chrome.tabs.onActivated.removeListener(activated)
      chrome.tabs.onUpdated.removeListener(updated)
      chrome.runtime.onMessage.removeListener(message)
    }
  }, [])

  useEffect(() => {
    if (!sessionId) return
    let stopped = false
    const poll = async () => {
      try {
        const result = await api.session(sessionId)
        if (stopped) return
        setSession(result.session)
        if (result.session.status === "succeeded") await refresh()
        if (!sessionStatusView(result.session).terminal) window.setTimeout(poll, 900)
      } catch (cause) {
        if (!stopped) setError(cause instanceof Error ? cause.message : "读取进度失败")
      }
    }
    void poll()
    return () => {
      stopped = true
    }
  }, [sessionId])

  const skill = skills.find(item => item.id === selected)
  const status = session ? sessionStatusView(session) : undefined

  return (
    <main className="sidepanel-shell">
      <header className="panel-header">
        <div>
          <span className="eyebrow">{domain || "当前标签页"}</span>
          <h1>萃取知识</h1>
        </div>
        <button
          className="icon-button icon-only"
          onClick={() => refresh()}
          aria-label="刷新当前域名"
          title="刷新当前域名"
        >
          <Icon name="refresh" />
        </button>
      </header>

      {status && (
        <section className={`session-status ${session?.status ?? ""}`} aria-live="polite">
          <span className="status-line">
            <i aria-hidden="true" />
            <strong>{status.label}</strong>
          </span>
          <span>{status.detail}</span>
        </section>
      )}

      {skills.length > 1 && (
        <label className="skill-select">
          <span>当前 Skill</span>
          <select value={selected} onChange={event => setSelected(event.target.value)}>
            {skills.map(item => (
              <option value={item.id} key={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <nav className="view-tabs" aria-label="知识查看方式">
        <button className={mode === "diff" ? "active" : ""} onClick={() => setMode("diff")}>
          <span className="icon-label">
            <Icon name="diff" />
            本次变化
          </span>
        </button>
        <button className={mode === "document" ? "active" : ""} onClick={() => setMode("document")}>
          <span className="icon-label">
            <Icon name="document" />
            当前文档
          </span>
        </button>
      </nav>

      {loading && (
        <div className="skeleton" aria-label="加载中">
          <i />
          <i />
          <i />
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!loading && !skill && !session && (
        <div className="empty">
          <strong>这个域名还没有知识 Skill</strong>
          <p>点击扩展弹窗中的“开始蒸馏”，创建第一份可持续迭代的知识文档。</p>
        </div>
      )}

      {skill && (
        <section className="skill-view">
          <div className="skill-title">
            <span className="document-mark" aria-hidden="true">
              S
            </span>
            <div>
              <h2>{skill.name}</h2>
              <p>{skill.summary}</p>
            </div>
          </div>
          {mode === "document" ? (
            <pre className="markdown-text">{skill.expandedMarkdown}</pre>
          ) : (
            <pre className="diff">
              {skill.latestDiff.map((part, index) => (
                <span className={part.type} key={index}>
                  {part.value}
                </span>
              ))}
            </pre>
          )}
        </section>
      )}
    </main>
  )
}
