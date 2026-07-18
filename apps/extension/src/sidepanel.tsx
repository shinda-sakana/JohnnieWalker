import { useEffect, useState } from "react"
import { api, type DistillSession, type DomainSkillPreview } from "./api"
import { sessionStatusView } from "./session-status"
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
    <main>
      <header>
        <div>
          <small>{domain || "当前标签页"}</small>
          <h1>萃取知识</h1>
        </div>
        <button onClick={() => refresh()}>刷新</button>
      </header>
      {status && (
        <section className={`session-status ${session?.status ?? ""}`}>
          <strong>{status.label}</strong>
          <span>{status.detail}</span>
        </section>
      )}
      {skills.length > 1 && (
        <select value={selected} onChange={event => setSelected(event.target.value)}>
          {skills.map(item => (
            <option value={item.id} key={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      )}
      <nav>
        <button className={mode === "diff" ? "active" : ""} onClick={() => setMode("diff")}>
          本次变化
        </button>
        <button
          className={mode === "document" ? "active" : ""}
          onClick={() => setMode("document")}
        >
          当前文档
        </button>
      </nav>
      {loading && <p className="empty">加载中…</p>}
      {error && <p className="error">{error}</p>}
      {!loading && !skill && !session && (
        <p className="empty">这个域名还没有知识 Skill。点击扩展中的“开始蒸馏”创建第一份文档。</p>
      )}
      {skill && (
        <section>
          <div className="title">
            <h2>{skill.name}</h2>
            <p>{skill.summary}</p>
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
