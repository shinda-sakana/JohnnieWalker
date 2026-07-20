import type { TimelineEvent } from "./timeline"

export type ExplorationNode = {
  id: string
  parentId?: string
  tag: string
  role?: string
  label?: string
  summary: string
  childCount: number
}

type ReplayStep = {
  event: TimelineEvent
  nodeIds: string[]
}

export type ExplorationReplay = {
  nodes: ExplorationNode[]
  steps: ReplayStep[]
  rootId?: string
}

export type VisibleExplorationNode = ExplorationNode & {
  depth: number
  visits: number
  firstStep: number
  exposed: boolean
  read: boolean
  searchHit: boolean
  evidence: boolean
  current: boolean
}

const stringArray = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []

function eventNodeIds(event: TimelineEvent, knownIds: Set<string>) {
  const input =
    event.input && typeof event.input === "object" && !Array.isArray(event.input)
      ? (event.input as Record<string, unknown>)
      : {}
  const explicit = [
    ...event.nodeIds,
    ...(typeof input.nodeId === "string" ? [input.nodeId] : []),
    ...stringArray(input.nodeIds),
    ...(typeof input.regionId === "string" && knownIds.has(input.regionId) ? [input.regionId] : []),
  ]
  for (const id of knownIds) if (event.outputSummary.includes(id)) explicit.push(id)
  return [...new Set(explicit.filter(Boolean))]
}

export function buildExplorationReplay(
  nodes: ExplorationNode[],
  events: TimelineEvent[],
): ExplorationReplay {
  const knownIds = new Set(nodes.map(node => node.id))
  const steps = [...events]
    .sort((left, right) => left.createdAt - right.createdAt || left.id - right.id)
    .map(event => ({ event, nodeIds: eventNodeIds(event, knownIds) }))
  return { nodes, steps, rootId: nodes.find(node => !node.parentId)?.id }
}

export function explorationStateAt(replay: ExplorationReplay, requestedStep: number) {
  const step = Math.max(0, Math.min(Math.trunc(requestedStep) || 0, replay.steps.length))
  const lookup = new Map(replay.nodes.map(node => [node.id, node]))
  const children = new Map<string, ExplorationNode[]>()
  for (const node of replay.nodes) {
    if (!node.parentId) continue
    const siblings = children.get(node.parentId) ?? []
    siblings.push(node)
    children.set(node.parentId, siblings)
  }
  const state = new Map<
    string,
    Omit<VisibleExplorationNode, keyof ExplorationNode | "depth" | "current">
  >()
  const currentIds = new Set<string>()
  const reveal = (id: string, at: number, direct: boolean, type: string, readThrough = false) => {
    const node = lookup.get(id)
    if (node?.parentId) reveal(node.parentId, at, false, type)
    const previous = state.get(id)
    state.set(id, {
      visits: (previous?.visits ?? 0) + (direct ? 1 : 0),
      firstStep: previous?.firstStep ?? at,
      exposed: true,
      read: previous?.read || ((direct || readThrough) && type === "read_content"),
      searchHit: previous?.searchHit || (direct && type === "search_snapshot"),
      evidence: previous?.evidence || (direct && type === "finish_reading"),
    })
    if (at === step && (direct || !previous)) currentIds.add(id)
  }
  const revealReadSubtree = (id: string, at: number) => {
    for (const child of children.get(id) ?? []) {
      reveal(child.id, at, false, "read_content", true)
      revealReadSubtree(child.id, at)
    }
  }

  if (replay.rootId) reveal(replay.rootId, 0, false, "root")
  for (let index = 0; index < step; index++) {
    const item = replay.steps[index]
    for (const id of item.nodeIds) {
      reveal(id, index + 1, true, item.event.type)
      if (item.event.type === "read_content") revealReadSubtree(id, index + 1)
    }
  }

  const unknownIds = [...state.keys()].filter(id => !lookup.has(id))
  const materialized = [...replay.nodes]
  if (unknownIds.length) {
    materialized.push({
      id: "__unknown__",
      parentId: replay.rootId,
      tag: "unknown",
      label: "关系未知",
      summary: "旧会话未保存该节点的父子关系",
      childCount: unknownIds.length,
    })
    for (const id of unknownIds)
      materialized.push({
        id,
        parentId: "__unknown__",
        tag: "node",
        label: id,
        summary: "无法从当前快照索引定位",
        childCount: 0,
      })
    state.set("__unknown__", {
      visits: 0,
      firstStep: Math.min(...unknownIds.map(id => state.get(id)!.firstStep)),
      exposed: true,
      read: false,
      searchHit: false,
      evidence: false,
    })
  }

  const parentOf = new Map(materialized.map(node => [node.id, node.parentId]))
  const depth = (id: string) => {
    let value = 0,
      parent = parentOf.get(id)
    const seen = new Set([id])
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      value++
      parent = parentOf.get(parent)
    }
    return value
  }
  const nodes = materialized.flatMap(node => {
    const flags = state.get(node.id)
    return flags
      ? [{ ...node, depth: depth(node.id), ...flags, current: currentIds.has(node.id) }]
      : []
  })
  return { step, total: replay.steps.length, currentEvent: replay.steps[step - 1]?.event, nodes }
}
