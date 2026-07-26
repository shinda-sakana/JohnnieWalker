import type {
  CaptureDocument,
  CaptureNode,
  LiveTreeNode,
  LiveTreePatch,
  LiveTreeState,
} from "../contracts"

const allowedAttributes = new Set([
  "href", "src", "alt", "title", "role", "datetime", "itemprop", "content", "duration", "poster",
])
const excludedTags = new Set(["script", "style", "noscript", "template"])
const semanticRoles: Record<string, string> = {
  header: "banner", nav: "navigation", main: "main", article: "article",
  aside: "complementary", footer: "contentinfo", dialog: "dialog",
}

const clone = <T>(value: T): T => structuredClone(value)
const treeId = () => `tree-${crypto.randomUUID()}`
const normalizeText = (value?: string) => value?.replace(/\s+/g, " ").trim() ?? ""
const safeAttributes = (value?: Record<string, string>) =>
  Object.fromEntries(Object.entries(value ?? {}).filter(([name]) => {
    const key = name.toLowerCase()
    return allowedAttributes.has(key) || key.startsWith("aria-")
  }))

function buildState(input: CaptureDocument, id = treeId()): LiveTreeState {
  const nodes: Record<string, LiveTreeNode> = {}
  let sequence = 0
  const visit = (source: CaptureNode, parentId: string | undefined, domPath: number[]): string | undefined => {
    const tag = source.tag.toLowerCase()
    if (excludedTags.has(tag)) return undefined
    const nodeId = `n-${++sequence}`
    const attributes = safeAttributes(source.attributes)
    nodes[nodeId] = {
      id: nodeId,
      parentId,
      childIds: [],
      domPath,
      tag,
      role: source.role ?? attributes.role ?? semanticRoles[tag],
      attributes,
      boundary: source.boundary,
      directText: tag === "input" || tag === "textarea" || tag === "select" ? "" : normalizeText(source.text),
      aggregateText: "",
      stats: { childCount: 0, textChars: 0 },
    }
    nodes[nodeId].childIds = (source.children ?? [])
      .map((child, index) => visit(child, nodeId, [...domPath, index]))
      .filter((childId): childId is string => Boolean(childId))
    return nodeId
  }
  const rootId = visit(input.root, undefined, [])
  if (!rootId) throw new Error("Document root cannot be excluded")
  const state = { treeId: id, version: 1, title: input.title, url: input.url, rootId, nodes }
  recompute(state)
  return state
}

function recompute(state: LiveTreeState) {
  const walk = (nodeId: string, path: number[]): string => {
    const node = state.nodes[nodeId]
    if (!node) throw new Error(`Live tree node not found: ${nodeId}`)
    node.domPath = path
    const childText = node.childIds.map((id, index) => walk(id, [...path, index])).filter(Boolean)
    node.aggregateText = [node.directText, ...childText].filter(Boolean).join("\n")
    node.stats = { childCount: node.childIds.length, textChars: Array.from(node.aggregateText).length }
    return node.aggregateText
  }
  walk(state.rootId, [])
}

function nodeOf(state: LiveTreeState, nodeId: string) {
  const node = state.nodes[nodeId]
  if (!node) throw new Error(`Live tree node not found: ${nodeId}`)
  return node
}

function applyPatch(state: LiveTreeState, patch: LiveTreePatch) {
  if (patch.type === "updateText") nodeOf(state, patch.nodeId).directText = normalizeText(patch.directText)
  else if (patch.type === "updateAttributes") nodeOf(state, patch.nodeId).attributes = safeAttributes(patch.attributes)
  else if (patch.type === "removeNode") {
    const target = nodeOf(state, patch.nodeId)
    if (!target.parentId) throw new Error("Cannot remove the live tree root")
    const parent = nodeOf(state, target.parentId)
    parent.childIds = parent.childIds.filter(id => id !== target.id)
    const remove = (id: string) => {
      const current = nodeOf(state, id)
      current.childIds.forEach(remove)
      delete state.nodes[id]
    }
    remove(target.id)
  } else if (patch.type === "moveNode") {
    const target = nodeOf(state, patch.nodeId)
    const nextParent = nodeOf(state, patch.parentId)
    if (!target.parentId) throw new Error("Cannot move the live tree root")
    let cursor: LiveTreeNode | undefined = nextParent
    while (cursor) {
      if (cursor.id === target.id) throw new Error("Cannot move a node beneath itself")
      cursor = cursor.parentId ? state.nodes[cursor.parentId] : undefined
    }
    const previousParent = nodeOf(state, target.parentId)
    previousParent.childIds = previousParent.childIds.filter(id => id !== target.id)
    target.parentId = nextParent.id
    nextParent.childIds.splice(Math.max(0, Math.min(patch.index, nextParent.childIds.length)), 0, target.id)
  } else {
    const parent = nodeOf(state, patch.parentId)
    const source = patch.node
    const add = (value: CaptureNode, parentId: string): string => {
      const id = `n-${crypto.randomUUID()}`
      const tag = value.tag.toLowerCase()
      const attributes = safeAttributes(value.attributes)
      state.nodes[id] = {
        id, parentId, childIds: [], domPath: [], tag,
        role: value.role ?? attributes.role ?? semanticRoles[tag], attributes,
        boundary: value.boundary,
        directText: tag === "input" || tag === "textarea" || tag === "select" ? "" : normalizeText(value.text),
        aggregateText: "", stats: { childCount: 0, textChars: 0 },
      }
      state.nodes[id].childIds = (value.children ?? []).map(child => add(child, id))
      return id
    }
    const id = add(source, parent.id)
    parent.childIds.splice(Math.max(0, Math.min(patch.index, parent.childIds.length)), 0, id)
  }
}

export function createLiveDocumentTree(initial: CaptureDocument) {
  return createTreeController(buildState(initial))
}

export function restoreLiveDocumentTree(saved: LiveTreeState) {
  const restored = clone(saved)
  recompute(restored)
  return createTreeController(restored)
}

function createTreeController(initial: LiveTreeState) {
  let current = initial
  return {
    state: () => clone(current),
    node: (nodeId: string) => current.nodes[nodeId] ? clone(current.nodes[nodeId]) : undefined,
    findByDomPath(path: number[]) {
      const found = Object.values(current.nodes).find(node =>
        node.domPath.length === path.length && node.domPath.every((part, index) => part === path[index]))
      return found ? clone(found) : undefined
    },
    applyPatches(patches: LiveTreePatch[]) {
      if (!patches.length) return clone(current)
      const draft = clone(current)
      patches.forEach(patch => applyPatch(draft, patch))
      recompute(draft)
      draft.version++
      current = draft
      return clone(current)
    },
    replaceDocument(input: CaptureDocument) {
      current = buildState(input)
      return clone(current)
    },
    refreshDocument(input: CaptureDocument) {
      const refreshed = buildState(input, current.treeId)
      refreshed.version = current.version + 1
      current = refreshed
      return clone(current)
    },
  }
}

export type LiveDocumentTree = ReturnType<typeof createLiveDocumentTree>
