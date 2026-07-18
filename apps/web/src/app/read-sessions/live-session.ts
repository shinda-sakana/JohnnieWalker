export function mergeSessionSnapshot<
  T extends { id: string },
  D extends { session: T; snapshot?: unknown },
>(sessions: T[], detail: D): T[] {
  return sessions.map(session =>
    session.id === detail.session.id
      ? ({ ...detail.session, snapshot: detail.snapshot } as T)
      : session,
  )
}

export function shouldFollowTimeline(metrics: {
  scrollTop: number
  clientHeight: number
  scrollHeight: number
}) {
  return metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight <= 80
}
