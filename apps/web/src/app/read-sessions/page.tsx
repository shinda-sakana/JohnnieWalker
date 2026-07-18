import { runtime } from "@/server/runtime"
import { ReadSessionExplorer } from "./read-session-explorer"

export const dynamic = "force-dynamic"

export default function ReadSessionsPage() {
  return (
    <>
      <div className="session-hero">
        <div>
          <span className="eyebrow">Agent observability</span>
          <h1>蒸馏会话</h1>
          <p className="muted">回放模型对话、文档访问路径、证据返回与最终知识产物。</p>
        </div>
      </div>
      <ReadSessionExplorer initialSessions={runtime().documentSessions.listSessions()} />
    </>
  )
}
