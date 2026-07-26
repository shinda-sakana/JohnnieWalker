export type CandidateTraceState = { terminal: boolean; selectable: boolean }

export const createRequestTraceId = (sessionId: string, revision: number, ordinal: number) =>
  `${sessionId}:${revision}:${ordinal}`

const digest = (value: string) => {
  let hash = 2166136261
  for (const character of value) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return (hash >>> 0).toString(16).padStart(8, "0")
}

export function sanitizeAnchor(anchor: string) {
  const structuralPrefix = anchor.split(":", 3).join(":")
  return { digest: digest(anchor), structuralPrefix }
}

export function summarizeCandidates(candidates: CandidateTraceState[]) {
  const terminal = candidates.filter(candidate => candidate.terminal).length
  return {
    total: candidates.length,
    terminal,
    incomplete: candidates.length - terminal,
    selectable: candidates.filter(candidate => candidate.selectable).length,
  }
}
