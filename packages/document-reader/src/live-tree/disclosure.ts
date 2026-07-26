import type { CaretLocator, LiveTreeNode, LiveTreeState } from "../contracts"

type DisclosedNode = Omit<LiveTreeNode, "aggregateText">
type InitialDisclosedNode = DisclosedNode & { depth: number; omittedChildCount?: number }

const view = (node: LiveTreeNode): DisclosedNode => ({
  id: node.id,
  parentId: node.parentId,
  childIds: node.childIds.slice(),
  domPath: node.domPath.slice(),
  tag: node.tag,
  role: node.role,
  attributes: { ...node.attributes },
  boundary: node.boundary,
  directText: node.directText,
  stats: { ...node.stats },
})

const required = (state: LiveTreeState, id: string) => {
  const node = state.nodes[id]
  if (!node) throw new Error(`Live tree node not found: ${id}`)
  return node
}

export function buildInitialDisclosure(state: LiveTreeState, maximumDepth = 3) {
  const nodes: InitialDisclosedNode[] = []
  const walk = (id: string, depth: number) => {
    const node = required(state, id)
    nodes.push({ ...view(node), depth, ...(depth === maximumDepth && node.childIds.length
      ? { omittedChildCount: node.childIds.length }
      : {}) })
    if (depth < maximumDepth) node.childIds.forEach(childId => walk(childId, depth + 1))
  }
  walk(state.rootId, 0)
  return { treeId: state.treeId, version: state.version, nodes }
}

export function buildCaretDisclosure(state: LiveTreeState, locator: CaretLocator) {
  if (locator.treeId !== state.treeId) throw new Error("Caret locator belongs to another live tree")
  const active = required(state, locator.nodeId)
  const points = Array.from(active.directText)
  if (locator.offset < 0 || locator.offset > points.length) throw new Error("Caret offset is outside the active node")
  const ancestors: DisclosedNode[] = []
  let parentId = active.parentId
  while (parentId) {
    const parent = required(state, parentId)
    ancestors.unshift(view(parent))
    parentId = parent.parentId
  }
  const parent = active.parentId ? required(state, active.parentId) : undefined
  const index = parent?.childIds.indexOf(active.id) ?? -1
  return {
    treeId: state.treeId,
    version: state.version,
    activeNodeId: active.id,
    ancestors,
    active: view(active),
    precedingSiblings: parent ? parent.childIds.slice(Math.max(0, index - 2), index).map(id => view(required(state, id))) : [],
    followingSiblings: parent ? parent.childIds.slice(index + 1, index + 3).map(id => view(required(state, id))) : [],
    children: active.childIds.slice(0, 20).map(id => view(required(state, id))),
    caret: { before: points.slice(0, locator.offset).join(""), after: points.slice(locator.offset).join("") },
  }
}

export type CaretDisclosure = ReturnType<typeof buildCaretDisclosure>
