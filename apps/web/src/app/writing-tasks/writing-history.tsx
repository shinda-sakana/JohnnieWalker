"use client"

import type { WritingTask, WritingTaskStatus } from "@browser-distill/shared"
import { useMemo, useState } from "react"
import { filterWritingTasks, writingHistoryActions } from "./writing-history-model"

const statusLabels: Record<WritingTaskStatus, string> = {
  preparing: "准备中",
  researching: "探索知识中",
  generating: "生成中",
  completed: "已完成",
  failed: "失败",
  cancelled: "已取消",
}

export function WritingHistory({ initialTasks }: { initialTasks: WritingTask[] }) {
  const [tasks, setTasks] = useState(initialTasks)
  const [query, setQuery] = useState("")
  const [status, setStatus] = useState<"all" | WritingTaskStatus>("all")
  const [error, setError] = useState("")
  const visible = useMemo(() => filterWritingTasks(tasks, { query, status }), [tasks, query, status])

  async function remove(id: string) {
    if (!confirm("永久删除这个写作任务？")) return
    const response = await fetch(`/api/writing-tasks/${id}`, { method: "DELETE" })
    if (!response.ok) throw new Error("删除失败")
    setTasks(current => current.filter(task => task.id !== id))
  }

  async function retry(id: string) {
    const response = await fetch(`/api/writing-tasks/${id}/retry`, { method: "POST" })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error ?? "重试失败")
    setTasks(current => current.map(task => (task.id === id ? body.task : task)))
  }

  async function act(action: () => Promise<void>) {
    setError("")
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return (
    <section className="writing-history">
      <div className="writing-history-filters">
        <input value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索页面、需求或正文" />
        <select value={status} onChange={event => setStatus(event.target.value as typeof status)}>
          <option value="all">全部状态</option>
          {Object.entries(statusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="writing-history-list">
        {visible.map(task => {
          const actions = writingHistoryActions(task)
          return (
            <article className="writing-history-card" key={task.id}>
              <header><span className={`history-status ${task.status}`}>{statusLabels[task.status]}</span><time>{new Date(task.createdAt).toLocaleString()}</time></header>
              <h2>{task.pageTitle || task.normalizedPageUrl}</h2>
              <a href={task.pageUrl} target="_blank" rel="noreferrer">{task.normalizedPageUrl}</a>
              <p className="history-requirement">{task.requirement}</p>
              {(task.editedText || task.draft) && <pre>{task.editedText || task.draft}</pre>}
              {task.error && <p className="error">{task.error}</p>}
              <footer>
                {actions.includes("copy") && <button onClick={() => void navigator.clipboard.writeText(task.editedText || task.draft)}>复制正文</button>}
                {actions.includes("retry") && <button onClick={() => void act(() => retry(task.id))}>重试</button>}
                {actions.includes("delete") && <button className="danger-button" onClick={() => void act(() => remove(task.id))}>删除</button>}
              </footer>
            </article>
          )
        })}
        {visible.length === 0 && <div className="writing-history-empty">没有符合条件的历史任务。</div>}
      </div>
    </section>
  )
}
