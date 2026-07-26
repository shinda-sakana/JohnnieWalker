export type PageStructureNode = {
  id: string
  path: string[]
  text: string
}

export type PageStructure = {
  pageTitle: string
  nodes: PageStructureNode[]
  activeNodeId?: string
  caretBefore: string
  caretAfter: string
}

export type PageContextSnapshot = {
  version: number
  pageTitle: string
  outline: string[][]
  nodes: PageStructureNode[]
  activePath: string[]
  activeSummary: string
  caretNeighborhood: { before: string; after: string }
  recentEdits: Array<{ nodeId: string; text: string; timestamp: number }>
}

export type PageContextVersionChange = {
  version: number
  affectsActiveContext: boolean
}

const bounded = (value: string, maximum: number) => value.slice(-maximum)
const normalizeNode = (node: PageStructureNode): PageStructureNode => ({
  id: node.id.slice(0, 500),
  path: node.path.slice(0, 12).map(part => part.slice(0, 500)),
  text: node.text.slice(0, 8_000),
})

const sameActiveContext = (left: PageContextSnapshot, right: PageContextSnapshot) =>
  JSON.stringify(left.activePath) === JSON.stringify(right.activePath) &&
  left.activeSummary === right.activeSummary &&
  left.caretNeighborhood.before === right.caretNeighborhood.before &&
  left.caretNeighborhood.after === right.caretNeighborhood.after

export function createPageContextIndexer(options: {
  readDocument(): PageStructure
  debounceMs?: number
  recentEditLimit?: number
  onVersion?(change: PageContextVersionChange): void
  setTimer?: (callback: () => void, delay: number) => unknown
  clearTimer?: (timer: unknown) => void
}) {
  const debounceMs = options.debounceMs ?? 250
  const recentEditLimit = options.recentEditLimit ?? 20
  const setTimer = options.setTimer ?? ((callback, delay) => setTimeout(callback, delay))
  const clearTimer = options.clearTimer ?? (timer => clearTimeout(timer as ReturnType<typeof setTimeout>))
  let timer: unknown
  let current: PageContextSnapshot | undefined
  const recentEdits: PageContextSnapshot["recentEdits"] = []

  const build = (structure: PageStructure, version: number): PageContextSnapshot => {
    const nodes = structure.nodes.map(normalizeNode)
    const active = nodes.find(node => node.id === structure.activeNodeId)
    return {
      version,
      pageTitle: structure.pageTitle.slice(0, 500),
      outline: nodes.map(node => node.path),
      nodes,
      activePath: active?.path ?? [],
      activeSummary: active?.text.slice(0, 2_000) ?? "",
      caretNeighborhood: {
        before: bounded(structure.caretBefore, 4_000),
        after: structure.caretAfter.slice(0, 2_000),
      },
      recentEdits: recentEdits.slice(),
    }
  }

  const reconcile = () => {
    if (timer !== undefined) {
      clearTimer(timer)
      timer = undefined
    }
    const previous = current
    current = build(options.readDocument(), (previous?.version ?? 0) + 1)
    options.onVersion?.({
      version: current.version,
      affectsActiveContext: !previous || !sameActiveContext(previous, current),
    })
    return current
  }

  return {
    start: reconcile,
    reconcile,
    snapshot() {
      if (!current) throw new Error("PageContext indexer has not started")
      return current
    },
    applyEdit(edit: { nodeId: string; text: string }) {
      if (!current) throw new Error("PageContext indexer has not started")
      const text = edit.text.slice(0, 8_000)
      recentEdits.push({ nodeId: edit.nodeId.slice(0, 500), text: text.slice(0, 500), timestamp: Date.now() })
      recentEdits.splice(0, Math.max(0, recentEdits.length - recentEditLimit))
      const previous = current
      const nodes = current.nodes.map(node => node.id === edit.nodeId ? { ...node, text } : node)
      const active = nodes.find(node => JSON.stringify(node.path) === JSON.stringify(current!.activePath))
      current = {
        ...current,
        version: current.version + 1,
        nodes,
        outline: nodes.map(node => node.path),
        activeSummary: active?.text.slice(0, 2_000) ?? current.activeSummary,
        recentEdits: recentEdits.slice(),
      }
      options.onVersion?.({
        version: current.version,
        affectsActiveContext: !sameActiveContext(previous, current),
      })
      return current
    },
    markDirty(_nodeId?: string) {
      if (timer !== undefined) clearTimer(timer)
      timer = setTimer(reconcile, debounceMs)
    },
    destroy() {
      if (timer !== undefined) clearTimer(timer)
      timer = undefined
    },
  }
}
