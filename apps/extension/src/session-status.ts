import type { DistillSession } from "./api"

export function sessionStatusView(session: DistillSession) {
  const labels: Record<DistillSession["status"], string> = {
    queued: "等待开始",
    reading: "正在探索网页",
    distilling: "正在生成知识 Skill",
    succeeded: "蒸馏完成",
    failed: "蒸馏失败",
  }
  const terminal = session.status === "succeeded" || session.status === "failed"
  const detail = session.error
    ? session.error
    : `${session.phase} · ${session.toolCalls} 次探索 · 已读取 ${session.characters.toLocaleString()} 字符`
  return { label: labels[session.status], detail, terminal }
}
