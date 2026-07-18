"use client"
import { useEffect, useState } from "react"
export default function Settings() {
  const [enabled, setEnabled] = useState(true),
    [minutes, setMinutes] = useState(60),
    [status, setStatus] = useState("")
  useEffect(() => {
    fetch("/api/settings")
      .then(r => r.json())
      .then(v => {
        setEnabled(v.autoReviewEnabled)
        setMinutes(v.reviewIntervalMinutes)
      })
  }, [])
  async function save() {
    const r = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ autoReviewEnabled: enabled, reviewIntervalMinutes: minutes }),
    })
    setStatus(r.ok ? "设置已保存" : "保存失败")
  }
  return (
    <section className="panel">
      <h1>设置</h1>
      <label>
        <input
          style={{ width: "auto" }}
          type="checkbox"
          checked={enabled}
          onChange={e => setEnabled(e.target.checked)}
        />{" "}
        启用自动复盘
      </label>
      <label>
        <p>复盘间隔（分钟）</p>
        <input
          type="number"
          min="1"
          value={minutes}
          onChange={e => setMinutes(Number(e.target.value))}
        />
      </label>
      <button className="primary" onClick={save}>
        保存设置
      </button>
      <p className="status">{status}</p>
      <p className="muted">DeepSeek API Key 仅从本地服务的 .env 读取，不会展示在浏览器中。</p>
    </section>
  )
}
