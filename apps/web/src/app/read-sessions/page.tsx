import { runtime } from "@/server/runtime"
import { ReadSessionExplorer } from "./read-session-explorer"

export const dynamic = "force-dynamic"

export default function ReadSessionsPage() {
  return (
    <>
      <h1>文档读取会话</h1>
      <p className="muted">检查快照探索过程、模型工具调用、披露字符数与失败原因。</p>
      <ReadSessionExplorer initialSessions={runtime().db.listDocumentReadSessions()} />
    </>
  )
}
