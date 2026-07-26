import { runtime } from "@/server/runtime"
import { WritingHistory } from "./writing-history"

export const dynamic = "force-dynamic"

export default function WritingTasksPage() {
  return (
    <>
      <div className="session-hero">
        <div>
          <span className="eyebrow">Writing archive</span>
          <h1>写作任务</h1>
          <p className="muted">查看所有页面的历史任务、研究过程和最终正文。后台历史仅支持复制，不会向页面插入内容。</p>
        </div>
      </div>
      <WritingHistory initialTasks={runtime().writingTasks.list({ limit: 500 })} />
    </>
  )
}
