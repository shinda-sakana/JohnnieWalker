import type { SnapshotTree } from "../contracts"
import { flattenNodes } from "../classifiers/signals"

export type SearchResult = { nodeId: string; role?: string; snippet: string; score: number }

export function createSnapshotSearch(snapshot: SnapshotTree) {
  const nodes = flattenNodes(snapshot)
  return (query: string, roles: string[] = [], limit = 10): SearchResult[] => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (!terms.length) return []
    return nodes
      .filter(node => !roles.length || (node.role && roles.includes(node.role)))
      .map(node => {
        const label = (node.label ?? "").toLowerCase()
        const text = (node.text ?? "").toLowerCase()
        const matches = terms.filter(term => label.includes(term) || text.includes(term))
        const score = matches.reduce((total, term) => total + (label.includes(term) ? 3 : 1), 0)
        return {
          nodeId: node.id,
          role: node.role,
          snippet: (node.label ?? node.text ?? "").slice(0, 240),
          score,
        }
      })
      .filter(result => result.score > 0)
      .sort((left, right) => right.score - left.score || left.nodeId.localeCompare(right.nodeId))
      .slice(0, Math.max(1, Math.min(limit, 50)))
  }
}
