import type { SnapshotNode, SnapshotTree } from "../contracts"

export function flattenNodes(tree: SnapshotTree) {
  const nodes: SnapshotNode[] = []
  const visit = (node: SnapshotNode) => {
    nodes.push(node)
    node.children.forEach(visit)
  }
  visit(tree.root)
  return nodes
}

export function searchableSnapshot(tree: SnapshotTree) {
  return [
    tree.title,
    JSON.stringify(tree.metadata),
    ...flattenNodes(tree).flatMap(node => [node.tag, node.role, node.label, node.text]),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
}
