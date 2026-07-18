"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"
import { mergeSessionSnapshot, shouldFollowTimeline } from "./live-session"
import {
  buildTimeline,
  filterTimeline,
  type TimelineEvent,
  type TimelineFilter,
  type TimelineMessage,
} from "./timeline"

type Snapshot = {
  id: string
  title: string
  url: string
  domain: string
  distillRequirement?: string
}
type Session = {
  id: string
  snapshotId: string
  status: string
  phase: string
  toolCalls: number
  characters: number
  error?: string
  finalContext?: any
  result?: any
  createdAt: number
  updatedAt: number
  completedAt?: number
  snapshot?: Snapshot
}
type Detail = {
  session: Session
  snapshot?: Snapshot
  messages: TimelineMessage[]
  events: TimelineEvent[]
  finalContext?: any
  result?: any
}

const timelineFilters: Array<[TimelineFilter, string]> = [
  ["all", "全部"],
  ["model", "模型对话"],
  ["access", "访问请求"],
  ["document", "文档返回"],
  ["error", "错误"],
]

function formatPayload(value: unknown) {
  if (typeof value === "string") return value
  return JSON.stringify(value, null, 2)
}

function duration(session: Session) {
  const end = session.completedAt ?? session.updatedAt
  const milliseconds = Math.max(0, end - session.createdAt)
  return milliseconds < 1_000 ? `${milliseconds} ms` : `${(milliseconds / 1_000).toFixed(1)} s`
}

export function ReadSessionExplorer({ initialSessions }: { initialSessions: Session[] }) {
  const [sessions, setSessions] = useState(initialSessions)
  const [selected, setSelected] = useState(initialSessions[0]?.id ?? "")
  const [detail, setDetail] = useState<Detail>()
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>("all")
  const [statusFilter, setStatusFilter] = useState("all")
  const [domainFilter, setDomainFilter] = useState("all")
  const [resultTab, setResultTab] = useState<"evidence" | "cards" | "skills">("evidence")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [connection, setConnection] = useState<"connecting" | "live" | "fallback" | "complete">(
    "connecting",
  )
  const [newRecords, setNewRecords] = useState(0)
  const timelineRef = useRef<HTMLDivElement>(null)
  const timelineEndRef = useRef<HTMLDivElement>(null)
  const previousTimelineLength = useRef(0)
  const session = sessions.find(item => item.id === selected)
  const domains = useMemo(
    () => [...new Set(sessions.map(item => item.snapshot?.domain).filter(Boolean))] as string[],
    [sessions],
  )
  const visibleSessions = sessions.filter(
    item =>
      (statusFilter === "all" || item.status === statusFilter) &&
      (domainFilter === "all" || item.snapshot?.domain === domainFilter),
  )
  const timeline = filterTimeline(
    buildTimeline(detail?.messages ?? [], detail?.events ?? []),
    timelineFilter,
  )

  async function inspect(id: string) {
    setSelected(id)
    setError("")
    try {
      const response = await fetch(`/api/distill-sessions/${id}`)
      const next = await response.json()
      if (!response.ok) throw new Error(next.error)
      setDetail(next)
      setSessions(current =>
        current.map(item => (item.id === id ? { ...next.session, snapshot: next.snapshot } : item)),
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "加载会话失败")
    }
  }

  useEffect(() => {
    if (!selected) return
    void inspect(selected)
    setConnection("connecting")
    const source = new EventSource(`/api/distill-sessions/${selected}/events`)
    let fallback: ReturnType<typeof setInterval> | undefined
    source.onopen = () => {
      setConnection("live")
      if (fallback) clearInterval(fallback)
      fallback = undefined
    }
    source.addEventListener("snapshot", event => {
      try {
        const next = JSON.parse((event as MessageEvent).data) as Detail
        setDetail(next)
        setSessions(current => mergeSessionSnapshot(current, next))
      } catch {
        setConnection("fallback")
      }
    })
    source.addEventListener("complete", () => {
      setConnection("complete")
      if (fallback) clearInterval(fallback)
      fallback = undefined
      source.close()
    })
    source.onerror = () => {
      setConnection("fallback")
      fallback ??= setInterval(() => void inspect(selected), 5_000)
    }
    return () => {
      source.close()
      if (fallback) clearInterval(fallback)
    }
  }, [selected])

  useEffect(() => {
    const added = timeline.length - previousTimelineLength.current
    const container = timelineRef.current
    if (added > 0 && container) {
      if (shouldFollowTimeline(container)) {
        timelineEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
        setNewRecords(0)
      } else setNewRecords(current => current + added)
    }
    previousTimelineLength.current = timeline.length
  }, [timeline.length])

  async function rerun() {
    if (!selected) return
    setBusy(true)
    setError("")
    try {
      const response = await fetch(`/api/distill-sessions/${selected}/rerun`, { method: "POST" })
      const next = await response.json()
      if (!response.ok) throw new Error(next.error)
      const detailResponse = await fetch(`/api/distill-sessions/${next.sessionId}`)
      const nextDetail = await detailResponse.json()
      if (!detailResponse.ok) throw new Error(nextDetail.error)
      setSessions(current => [{ ...nextDetail.session, snapshot: nextDetail.snapshot }, ...current])
      setDetail(nextDetail)
      setSelected(next.sessionId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "重跑失败")
    } finally {
      setBusy(false)
    }
  }

  const result = detail?.result
  const context = detail?.finalContext
  return (
    <div className="distill-console">
      <aside className="session-sidebar">
        <div className="session-filters">
          <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
            <option value="all">全部状态</option>
            <option value="reading">读取中</option>
            <option value="distilling">蒸馏中</option>
            <option value="succeeded">已完成</option>
            <option value="failed">失败</option>
          </select>
          <select value={domainFilter} onChange={event => setDomainFilter(event.target.value)}>
            <option value="all">全部域名</option>
            {domains.map(domain => (
              <option key={domain}>{domain}</option>
            ))}
          </select>
        </div>
        <div className="session-count">{visibleSessions.length} 个会话</div>
        <div className="session-list">
          {visibleSessions.length === 0 && <p className="muted">没有匹配的会话。</p>}
          {visibleSessions.map(item => (
            <button
              className={item.id === selected ? "selected" : ""}
              key={item.id}
              onClick={() => setSelected(item.id)}
            >
              <div className="session-list-head">
                <span className={`status-dot ${item.status}`} />
                <strong>{item.snapshot?.title ?? item.phase}</strong>
              </div>
              <small>{item.snapshot?.domain ?? "历史会话"}</small>
              <div className="session-list-meta">
                <span>{new Date(item.createdAt).toLocaleString()}</span>
                <span>{duration(item)}</span>
              </div>
            </button>
          ))}
        </div>
      </aside>

      <section className="session-workspace">
        {!session ? (
          <div className="empty-state">选择一个会话查看完整蒸馏过程。</div>
        ) : (
          <>
            <div className="session-summary panel">
              <div className="session-summary-title">
                <div>
                  <div className="session-kicker">
                    <span className={`status-dot ${session.status}`} />
                    <span className={`live-connection ${connection}`}>
                      {connection === "live"
                        ? "实时"
                        : connection === "fallback"
                          ? "重连中"
                          : connection === "complete"
                            ? "已结束"
                            : "连接中"}
                    </span>
                    {session.status} · {session.phase}
                  </div>
                  <h2>{detail?.snapshot?.title ?? session.snapshot?.title ?? "蒸馏会话"}</h2>
                  {(detail?.snapshot?.url ?? session.snapshot?.url) && (
                    <a
                      href={detail?.snapshot?.url ?? session.snapshot?.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {detail?.snapshot?.url ?? session.snapshot?.url}
                    </a>
                  )}
                </div>
                <button disabled={busy} onClick={rerun}>
                  {busy ? "正在创建…" : "使用原快照重跑"}
                </button>
              </div>
              <div className="session-metrics">
                <span>
                  <small>模型/工具轮次</small>
                  <b>{session.toolCalls}</b>
                </span>
                <span>
                  <small>披露字符</small>
                  <b>{session.characters.toLocaleString()}</b>
                </span>
                <span>
                  <small>运行耗时</small>
                  <b>{duration(session)}</b>
                </span>
                <span>
                  <small>消息记录</small>
                  <b>{detail?.messages.length ?? 0}</b>
                </span>
              </div>
              {detail?.snapshot?.distillRequirement && (
                <div className="session-requirement">
                  <small>用户蒸馏要求</small>
                  <p>{detail.snapshot.distillRequirement}</p>
                </div>
              )}
              {error && <p className="error">{error}</p>}
              {session.error && <p className="error">{session.error}</p>}
            </div>

            <div className="timeline-toolbar">
              <div>
                <h2>Agent 运行时间线</h2>
                <p className="muted">模型如何选择区域、访问哪些节点，以及网页返回了什么。</p>
              </div>
              <div className="filter-pills">
                {timelineFilters.map(([value, label]) => (
                  <button
                    key={value}
                    className={timelineFilter === value ? "active" : ""}
                    onClick={() => setTimelineFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div
              className="agent-timeline"
              ref={timelineRef}
              onScroll={() => {
                if (timelineRef.current && shouldFollowTimeline(timelineRef.current))
                  setNewRecords(0)
              }}
            >
              {newRecords > 0 && (
                <button
                  className="new-records"
                  onClick={() => {
                    timelineEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
                    setNewRecords(0)
                  }}
                >
                  {newRecords} 条新记录
                </button>
              )}
              {timeline.length === 0 && (
                <div className="empty-state">
                  该筛选下暂无记录。历史会话可能只包含文档访问事件。
                </div>
              )}
              {timeline.map(entry => {
                const text = formatPayload(entry.content)
                const long = text.length > 4_000
                return (
                  <article className={`timeline-entry ${entry.category}`} key={entry.key}>
                    <span className="timeline-node" />
                    <div className="timeline-card">
                      <div className="timeline-card-head">
                        <div>
                          <strong>{entry.title}</strong>
                          {entry.subtitle && <small>{entry.subtitle}</small>}
                        </div>
                        <div>
                          <time>{new Date(entry.createdAt).toLocaleTimeString()}</time>
                          {entry.characters !== undefined && (
                            <span>{entry.characters.toLocaleString()} 字符</span>
                          )}
                        </div>
                      </div>
                      {long ? (
                        <details>
                          <summary>展开完整返回（{text.length.toLocaleString()} 字符）</summary>
                          <pre>{text}</pre>
                        </details>
                      ) : (
                        <pre>{text}</pre>
                      )}
                    </div>
                  </article>
                )
              })}
              <div ref={timelineEndRef} />
            </div>

            <section className="session-results panel">
              <div className="result-heading">
                <div>
                  <span className="eyebrow">Distilled output</span>
                  <h2>最终蒸馏产物</h2>
                </div>
                <div className="result-tabs">
                  <button
                    className={resultTab === "evidence" ? "active" : ""}
                    onClick={() => setResultTab("evidence")}
                  >
                    最终证据
                  </button>
                  <button
                    className={resultTab === "cards" ? "active" : ""}
                    onClick={() => setResultTab("cards")}
                  >
                    知识卡片 {result?.cards?.length ?? 0}
                  </button>
                  <button
                    className={resultTab === "skills" ? "active" : ""}
                    onClick={() => setResultTab("skills")}
                  >
                    Skills {result?.domainSkillChanges?.length ?? 0}
                  </button>
                </div>
              </div>
              {resultTab === "evidence" && (
                <div className="evidence-grid">
                  {context?.evidence?.map((item: any, index: number) => (
                    <article key={`${item.nodeId}-${index}`}>
                      <div>
                        <span className="tag">{item.role ?? "content"}</span>
                        <code>{item.nodeId}</code>
                      </div>
                      <p>{item.content}</p>
                    </article>
                  ))}
                  {!context?.evidence?.length && <p className="muted">尚未生成最终证据。</p>}
                </div>
              )}
              {resultTab === "cards" && (
                <div className="output-grid">
                  {result?.cards?.map((card: any) => (
                    <article className="output-card" key={card.id ?? card.title}>
                      <span className="output-icon">◇</span>
                      <h3>{card.title}</h3>
                      <p>{card.summary}</p>
                      <ul>
                        {card.keyPoints?.map((point: string) => (
                          <li key={point}>{point}</li>
                        ))}
                      </ul>
                      <div>
                        {card.tags?.map((tag: string) => (
                          <span className="tag" key={tag}>
                            {tag}
                          </span>
                        ))}
                      </div>
                    </article>
                  ))}
                  {!result?.cards?.length && <p className="muted">尚未生成知识卡片。</p>}
                </div>
              )}
              {resultTab === "skills" && (
                <div className="output-grid">
                  {result?.domainSkillChanges?.map((skill: any) => (
                    <article className="output-card skill-output" key={skill.skillId}>
                      <span className="output-icon">S</span>
                      <h3>{skill.name}</h3>
                      <p>{skill.changeSummary}</p>
                      <code>{skill.slug}</code>
                      <div className="actions">
                        <Link
                          className="button-link"
                          href={`/knowledge-skills?skill=${encodeURIComponent(skill.skillId)}`}
                        >
                          查看 Skill 与版本 Diff
                        </Link>
                      </div>
                    </article>
                  ))}
                  {!result?.domainSkillChanges?.length && (
                    <p className="muted">本次没有新增或更新 Skill。</p>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </section>
    </div>
  )
}
