import type { VisibleExplorationNode } from "./exploration-tree"

export const FLOW_COMPACT_THRESHOLD = 400
export const FLOW_NODE_WIDTH = 176
export const FLOW_NODE_HEIGHT = 42

type LayoutNode = Pick<
  VisibleExplorationNode,
  "id" | "parentId" | "tag" | "label" | "role" | "summary" | "childCount" | "depth"
> &
  Partial<VisibleExplorationNode>

export function layoutExplorationFlow(nodes: LayoutNode[]) {
  const compact = nodes.length > FLOW_COMPACT_THRESHOLD
  const horizontalGap = compact ? 38 : 54
  const verticalGap = compact ? 12 : 22
  const width = compact ? 132 : FLOW_NODE_WIDTH
  const height = compact ? 30 : FLOW_NODE_HEIGHT
  const byId = new Map(nodes.map(node => [node.id, node]))
  const children = new Map<string | undefined, LayoutNode[]>()

  for (const node of nodes) {
    const parentId = node.parentId && byId.has(node.parentId) ? node.parentId : undefined
    const siblings = children.get(parentId) ?? []
    siblings.push(node)
    children.set(parentId, siblings)
  }

  const positions = new Map<string, { x: number; y: number }>()
  let nextLeaf = 0
  const visiting = new Set<string>()
  const place = (node: LayoutNode): number => {
    if (visiting.has(node.id)) return nextLeaf++
    visiting.add(node.id)
    const descendants = children.get(node.id) ?? []
    let row: number
    if (!descendants.length) {
      row = nextLeaf++
    } else {
      const rows = descendants.map(place)
      row = (rows[0] + rows[rows.length - 1]) / 2
    }
    visiting.delete(node.id)
    positions.set(node.id, {
      x: node.depth * (width + horizontalGap),
      y: row * (height + verticalGap),
    })
    return row
  }

  for (const root of children.get(undefined) ?? []) place(root)
  for (const node of nodes) if (!positions.has(node.id)) place(node)

  return {
    compact,
    nodes: nodes.map(node => ({
      id: node.id,
      position: positions.get(node.id)!,
      data: { node, compact },
      type: "domNode" as const,
      width,
      height,
    })),
    edges: nodes.flatMap(node =>
      node.parentId && byId.has(node.parentId)
        ? [
            {
              id: `${node.parentId}:${node.id}`,
              source: node.parentId,
              target: node.id,
              type: "straight" as const,
            },
          ]
        : [],
    ),
  }
}
