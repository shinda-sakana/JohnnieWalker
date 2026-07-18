import type { SemanticRegion, SnapshotNode } from "../contracts"

export function region(
  role: string,
  nodes: SnapshotNode[],
  label = role,
): SemanticRegion | undefined {
  if (!nodes.length) return undefined
  return {
    id: `region-${role}`,
    role,
    label,
    nodeIds: nodes.map(node => node.id),
    childCount: nodes.reduce((sum, node) => sum + node.stats.childCount, 0),
    textChars: nodes.reduce((sum, node) => sum + node.stats.textChars, 0),
  }
}
