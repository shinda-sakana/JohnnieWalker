"use client"
import { useState } from "react"
import { Icon } from "../semantic-icon"
type Version = { id: string; content: string; rationale: string; createdAt: number }
export function SkillActions({
  id,
  enabled,
  content,
  versions,
}: {
  id: string
  enabled: boolean
  content: string
  versions: Version[]
}) {
  const [text, setText] = useState(content),
    [message, setMessage] = useState("")
  async function patch(body: unknown) {
    const r = await fetch(`/api/skills/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
    setMessage(r.ok ? "已保存" : "保存失败")
    if (r.ok) location.reload()
  }
  return (
    <div>
      <textarea rows={6} value={text} onChange={e => setText(e.target.value)} />
      <div className="actions">
        <button onClick={() => patch({ content: text })}>
          <span className="icon-label">
            <Icon name="save" />
            保存新版本
          </span>
        </button>
        <button className="secondary" onClick={() => patch({ enabled: !enabled })}>
          {enabled ? "停用" : "启用"}
        </button>
      </div>
      <details>
        <summary>版本历史</summary>
        {versions.map(version => (
          <div className="row" key={version.id}>
            <small>
              {new Date(version.createdAt).toLocaleString()} · {version.rationale}
            </small>
            <button
              className="secondary"
              onClick={() =>
                patch({ content: version.content, rationale: `restore ${version.id}` })
              }
            >
              <span className="icon-label">
                <Icon name="restore" />
                恢复
              </span>
            </button>
          </div>
        ))}
      </details>
      <small>{message}</small>
    </div>
  )
}
export function ReviewButton() {
  const [state, setState] = useState("")
  return (
    <div className="actions">
      <button
        onClick={async () => {
          setState("复盘中…")
          const r = await fetch("/api/reviews", { method: "POST" })
          const data = await r.json()
          setState(data.status === "succeeded" ? "复盘完成" : (data.reason ?? data.error))
        }}
      >
        立即复盘
      </button>
      <span>{state}</span>
    </div>
  )
}
