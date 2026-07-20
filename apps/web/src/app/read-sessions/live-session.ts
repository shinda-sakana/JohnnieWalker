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

export function mergeLiveDetail<T extends object, U extends object>(
  current: T | undefined,
  live: U,
): T & U & { snapshotNodes: unknown } {
  const liveNodes = (live as { snapshotNodes?: unknown }).snapshotNodes
  const currentNodes = (current as { snapshotNodes?: unknown } | undefined)?.snapshotNodes
  return {
    ...(current ?? {}),
    ...live,
    snapshotNodes: liveNodes ?? currentNodes ?? [],
  } as unknown as T & U & { snapshotNodes: unknown }
}

export function shouldFollowTimeline(metrics: {
  scrollTop: number
  clientHeight: number
  scrollHeight: number
}) {
  return metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight <= 80
}
