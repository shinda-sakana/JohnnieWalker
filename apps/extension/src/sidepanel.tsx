import { useEffect, useState } from "react"
import { api, type DomainSkillPreview } from "./api"
import "./sidepanel.css"
export default function SidePanel() {
  const [domain, setDomain] = useState(""),
    [skills, setSkills] = useState<DomainSkillPreview[]>([]),
    [selected, setSelected] = useState(""),
    [mode, setMode] = useState<"diff" | "document">("diff"),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("")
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
        result.skills.some(s => s.id === current) ? current : (result.skills[0]?.id ?? ""),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : "加载失败")
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void refresh()
    const activated = () => void refresh(),
      updated = (_: number, change: { url?: string }, tab: chrome.tabs.Tab) => {
        if (change.url && tab.active) void refresh(change.url)
      },
      message = (value: any) => {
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
  const skill = skills.find(s => s.id === selected)
  return (
    <main>
      <header>
        <div>
          <small>{domain || "当前标签页"}</small>
          <h1>萃取知识</h1>
        </div>
        <button onClick={() => refresh()}>刷新</button>
      </header>
      {skills.length > 1 && (
        <select value={selected} onChange={e => setSelected(e.target.value)}>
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
        <button className={mode === "document" ? "active" : ""} onClick={() => setMode("document")}>
          当前文档
        </button>
      </nav>
      {loading && <p className="empty">加载中…</p>}
      {error && <p className="error">{error}</p>}
      {!loading && !skill && (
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
