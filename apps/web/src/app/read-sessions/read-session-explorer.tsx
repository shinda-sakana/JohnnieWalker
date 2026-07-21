"use client"

import Link from "next/link"
import { useEffect, useMemo, useRef, useState } from "react"
import { Icon } from "../semantic-icon"
import { mergeLiveDetail, mergeSessionSnapshot, shouldFollowTimeline } from "./live-session"
import { ExplorationVisualizer } from "./exploration-visualizer"
import type { ExplorationNode } from "./exploration-tree"
import {
  buildErrorReport,
  buildTimeline,
  errorLogId,
  filterTimeline,
  summarizeTimelineEntry,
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
  snapshotNodes: ExplorationNode[]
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
const categoryLabels = {
  model: "MODEL",
  access: "CALL",
  document: "RESULT",
  error: "ERROR",
} as const

function duration(session: Session) {
  const end = session.completedAt ?? session.updatedAt
  const ms = Math.max(0, end - session.createdAt)
  return ms < 1_000 ? `${ms} ms` : `${(ms / 1_000).toFixed(1)} s`
}

function JsonCode({ value }: { value: unknown }) {
  const json = typeof value === "string" ? value : JSON.stringify(value, null, 2)
  const parts = json.split(
    /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi,
  )
  return (
    <pre className="raw-code">
      <code>
        {parts.map((part, index) => {
          const className = /^".*"$/.test(part)
            ? parts[index + 1]?.trimStart().startsWith(":")
              ? "json-key"
              : "json-string"
            : /^(true|false)$/i.test(part)
              ? "json-boolean"
              : /^null$/i.test(part)
                ? "json-null"
                : /^-?\d/.test(part)
                  ? "json-number"
                  : ""
          return (
            <span className={className} key={index}>
              {part}
            </span>
          )
        })}
      </code>
    </pre>
  )
}

export function ReadSessionExplorer({ initialSessions }: { initialSessions: Session[] }) {
  const [sessions, setSessions] = useState(initialSessions)
  const [selected, setSelected] = useState(initialSessions[0]?.id ?? "")
  const [detail, setDetail] = useState<Detail>()
  const [timelineFilter, setTimelineFilter] = useState<TimelineFilter>("all")
  const [statusFilter, setStatusFilter] = useState("all")
  const [domainFilter, setDomainFilter] = useState("all")
  const [recordView, setRecordView] = useState<"simple" | "raw" | "visualize">("simple")
  const [resultTab, setResultTab] = useState<"evidence" | "skills">("evidence")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [connection, setConnection] = useState<"connecting" | "live" | "fallback" | "complete">(
    "connecting",
  )
  const [newRecords, setNewRecords] = useState(0)
  const [copiedLogId, setCopiedLogId] = useState("")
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
        const next = JSON.parse((event as MessageEvent).data) as Omit<Detail, "snapshotNodes"> & {
          snapshotNodes?: ExplorationNode[]
        }
        setDetail(current => mergeLiveDetail(current, next))
        setSessions(current => mergeSessionSnapshot(current, next))
      } catch {
        setConnection("fallback")
      }
    })
    source.addEventListener("complete", () => {
      setConnection("complete")
      if (fallback) clearInterval(fallback)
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
        <div className="sidebar-heading">
          <span>会话</span>
          <strong>{visibleSessions.length}</strong>
        </div>
        <div className="session-filter-group">
          <span>状态</span>
          <div>
            {[
              ["all", "全部"],
              ["reading", "读取"],
              ["distilling", "蒸馏"],
              ["succeeded", "完成"],
              ["failed", "失败"],
            ].map(([value, label]) => (
              <button
                className={statusFilter === value ? "active" : ""}
                onClick={() => setStatusFilter(value)}
                key={value}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {domains.length > 1 && (
          <div className="session-filter-group domain-filter">
            <span>域名</span>
            <div>
              <button
                className={domainFilter === "all" ? "active" : ""}
                onClick={() => setDomainFilter("all")}
              >
                全部
              </button>
              {domains.map(domain => (
                <button
                  className={domainFilter === domain ? "active" : ""}
                  onClick={() => setDomainFilter(domain)}
                  key={domain}
                >
                  {domain}
                </button>
              ))}
            </div>
          </div>
        )}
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
            <section className="session-summary">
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
                    <span>{session.phase}</span>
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
                  <span className="icon-label">
                    <Icon name="refresh" />
                    {busy ? "正在创建…" : "使用原快照重跑"}
                  </span>
                </button>
              </div>
              <div className="session-metrics">
                <span>
                  <small>工具调用</small>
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
            </section>

            <section className="timeline-section">
              <header className="timeline-toolbar">
                <div>
                  <span className="eyebrow">Agent trace</span>
                  <h2>文档访问与模型对话</h2>
                  <p>按调用语义查看 Agent 如何探索页面、读取节点并整理返回结果。</p>
                </div>
                <div className="trace-view-switch">
                  <button
                    className={recordView === "simple" ? "active" : ""}
                    onClick={() => setRecordView("simple")}
                  >
                    Simple
                  </button>
                  <button
                    className={recordView === "raw" ? "active" : ""}
                    onClick={() => setRecordView("raw")}
                  >
                    Raw
                  </button>
                  <button
                    className={recordView === "visualize" ? "active" : ""}
                    onClick={() => setRecordView("visualize")}
                  >
                    Visualize
                  </button>
                </div>
              </header>
              {recordView === "visualize" ? (
                <ExplorationVisualizer
                  nodes={detail?.snapshotNodes ?? []}
                  events={detail?.events ?? []}
                  sessionId={session.id}
                />
              ) : (
                <>
                  <div className="trace-filters">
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
                          timelineEndRef.current?.scrollIntoView({
                            behavior: "smooth",
                            block: "end",
                          })
                          setNewRecords(0)
                        }}
                      >
                        {newRecords} 条新记录
                      </button>
                    )}
                    {timeline.length === 0 && (
                      <div className="empty-state">当前筛选下没有访问记录。</div>
                    )}
                    {timeline.map(entry => {
                      const summary = summarizeTimelineEntry(entry)
                      const logId = entry.category === "error" ? errorLogId(entry, session.id) : ""
                      return (
                        <details
                          className={`trace-entry ${entry.category}`}
                          key={entry.key}
                          open={entry.category === "error"}
                        >
                          <summary>
                            <span className="trace-chevron" aria-hidden="true" />
                            <span className="trace-type">{categoryLabels[entry.category]}</span>
                            <span className="trace-title">
                              <strong>{entry.title}</strong>
                              <small>{entry.toolName ?? entry.subtitle ?? summary[0]?.[1]}</small>
                              {logId && <small className="trace-log-id">{logId}</small>}
                            </span>
                            <span className="trace-meta">
                              {entry.characters !== undefined &&
                                `${entry.characters.toLocaleString()} 字符 · `}
                              {new Date(entry.createdAt).toLocaleTimeString()}
                            </span>
                          </summary>
                          <div className="trace-detail">
                            {entry.category === "error" && (
                              <div className="error-log-actions">
                                <span>
                                  <small>Log ID</small>
                                  <code>{logId}</code>
                                </span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(
                                        buildErrorReport(entry, session.id, session.phase),
                                      )
                                      setCopiedLogId(logId)
                                      window.setTimeout(() => setCopiedLogId(""), 1_600)
                                    } catch {
                                      setError("复制失败，请检查浏览器剪贴板权限。")
                                    }
                                  }}
                                >
                                  {copiedLogId === logId ? "已复制" : "复制错误信息"}
                                </button>
                              </div>
                            )}
                            {recordView === "raw" ? (
                              <JsonCode value={entry.content} />
                            ) : (
                              <dl className="simple-fields">
                                {summary.length ? (
                                  summary.map(([label, value], index) => (
                                    <div key={`${label}-${index}`}>
                                      <dt>{label}</dt>
                                      <dd>{value}</dd>
                                    </div>
                                  ))
                                ) : (
                                  <div>
                                    <dt>状态</dt>
                                    <dd>该记录没有额外内容。</dd>
                                  </div>
                                )}
                              </dl>
                            )}
                          </div>
                        </details>
                      )
                    })}
                    <div ref={timelineEndRef} />
                  </div>
                </>
              )}
            </section>

            <section className="session-results">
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
              {resultTab === "skills" && (
                <div className="output-grid">
                  {result?.domainSkillChanges?.map((skill: any) => (
                    <article className="output-card skill-output" key={skill.skillId}>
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
