"use client"
import { useState } from "react"

export const canClearAllData = (value: string) => value === "CLEAR ALL DATA"

export function DataReset() {
  const [confirmation, setConfirmation] = useState("")
  const [status, setStatus] = useState("")
  const [busy, setBusy] = useState(false)
  async function clear() {
    setBusy(true)
    setStatus("")
    try {
      const response = await fetch("/api/settings/clear", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirmation }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? "清除失败")
      location.assign("/")
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "清除失败")
      setBusy(false)
    }
  }
  return (
    <section className="settings-section danger-zone">
      <header>
        <span className="settings-index">04</span>
        <div>
          <h2>清除所有数据</h2>
          <p>
            删除卡片、Skills、会话、写作历史任务、反馈、版本、队列和文档快照；设置、API Key 与模型配置会保留。
          </p>
        </div>
      </header>
      <div className="danger-controls">
        <div className="settings-field">
          <label htmlFor="clear-confirmation">输入 CLEAR ALL DATA 确认</label>
          <input
            id="clear-confirmation"
            value={confirmation}
            onChange={event => setConfirmation(event.target.value)}
            autoComplete="off"
          />
        </div>
        <button
          className="danger-button"
          disabled={!canClearAllData(confirmation) || busy}
          onClick={clear}
        >
          {busy ? "正在清除…" : "清除所有数据"}
        </button>
      </div>
      {status && (
        <p className="error" role="alert">
          {status}
        </p>
      )}
    </section>
  )
}
