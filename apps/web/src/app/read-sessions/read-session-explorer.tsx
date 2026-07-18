"use client"

import { useState } from "react"

type Session = {
  id: string
  snapshotId: string
  status: string
  phase: string
  toolCalls: number
  characters: number
  error?: string
  createdAt: number
  updatedAt: number
}
type Event = {
  id: number
  type: string
  input: unknown
  outputSummary: string
  nodeIds: string[]
  characters: number
  createdAt: number
}

export function ReadSessionExplorer({ initialSessions }: { initialSessions: Session[] }) {
  const [sessions, setSessions] = useState(initialSessions)
  const [selected, setSelected] = useState(initialSessions[0]?.id ?? "")
  const [events, setEvents] = useState<Event[]>([])
  const [busy, setBusy] = useState(false)
  const session = sessions.find(item => item.id === selected)

  async function inspect(id: string) {
    setSelected(id)
    const response = await fetch(`/api/distill-sessions/${id}`)
    const detail = await response.json()
    if (!response.ok) throw new Error(detail.error)
    setEvents(detail.events)
    setSessions(current => current.map(item => (item.id === id ? detail.session : item)))
  }

  async function rerun() {
    if (!selected) return
    setBusy(true)
    try {
      const response = await fetch(`/api/distill-sessions/${selected}/rerun`, { method: "POST" })
      const next = await response.json()
      if (!response.ok) throw new Error(next.error)
      const detailResponse = await fetch(`/api/distill-sessions/${next.sessionId}`)
      const detail = await detailResponse.json()
      if (!detailResponse.ok) throw new Error(detail.error)
      setSessions(current => [detail.session, ...current])
      setSelected(next.sessionId)
      setEvents(detail.events)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="session-browser">
      <aside>
        {sessions.length === 0 && <p className="muted">还没有读取会话。</p>}
        {sessions.map(item => (
          <button
            className={item.id === selected ? "selected" : ""}
            key={item.id}
            onClick={() => void inspect(item.id)}
          >
            <strong>{item.phase}</strong>
            <small>{new Date(item.createdAt).toLocaleString()}</small>
            <span className={`session-badge ${item.status}`}>{item.status}</span>
          </button>
        ))}
      </aside>
      <section className="panel session-detail">
        {!session ? (
          <p className="muted">选择一个会话查看详情。</p>
        ) : (
          <>
            <div className="row">
              <div>
                <h2>{session.phase}</h2>
                <p className="muted">{session.id}</p>
              </div>
              <button disabled={busy} onClick={rerun}>
                {busy ? "正在重跑…" : "使用原快照重跑"}
              </button>
            </div>
            <div className="session-metrics">
              <span>
                工具调用 <b>{session.toolCalls}</b>
              </span>
              <span>
                披露字符 <b>{session.characters.toLocaleString()}</b>
              </span>
              <span>
                状态 <b>{session.status}</b>
              </span>
            </div>
            {session.error && <p className="error">{session.error}</p>}
            <div className="event-list">
              {events.length === 0 && <p className="muted">点击左侧会话加载探索事件。</p>}
              {events.map(event => (
                <article key={event.id}>
                  <div className="row">
                    <strong>{event.type}</strong>
                    <small>{event.characters.toLocaleString()} 字符</small>
                  </div>
                  <p>{event.outputSummary}</p>
                  <details>
                    <summary>输入与节点</summary>
                    <pre>
                      {JSON.stringify({ input: event.input, nodeIds: event.nodeIds }, null, 2)}
                    </pre>
                  </details>
                </article>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
