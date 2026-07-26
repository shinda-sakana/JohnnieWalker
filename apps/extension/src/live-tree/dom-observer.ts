import type { CaptureNode, LiveTreePatch } from "@browser-distill/document-reader"
import {
  captureDomNode,
  isCapturableDomNode,
  type DomNodeLike,
} from "../document-capture"

type MutationLike = {
  type: string
  target: DomNodeLike
  attributeName?: string | null
  addedNodes?: ArrayLike<DomNodeLike>
  removedNodes?: ArrayLike<DomNodeLike>
}

const safeAttributes = (node: DomNodeLike) => Object.fromEntries(
  Array.from(node.attributes ?? [])
    .filter(attribute => {
      const name = attribute.name.toLowerCase()
      return !name.startsWith("on") && name !== "value"
    })
    .map(attribute => [attribute.name, attribute.value]),
)

export function mutationRecordsToPatches(
  records: MutationLike[],
  resolveNodeId: (node: DomNodeLike) => string | undefined,
): LiveTreePatch[] {
  const patches: LiveTreePatch[] = []
  for (const record of records) {
    const targetId = resolveNodeId(record.target)
    if (record.type === "characterData" && targetId) {
      patches.push({ type: "updateText", nodeId: targetId, directText: record.target.nodeValue ?? "" })
    } else if (record.type === "attributes" && targetId) {
      patches.push({ type: "updateAttributes", nodeId: targetId, attributes: safeAttributes(record.target) })
    } else if (record.type === "childList" && targetId) {
      for (const removed of Array.from(record.removedNodes ?? [])) {
        const nodeId = resolveNodeId(removed)
        if (nodeId) patches.push({ type: "removeNode", nodeId })
      }
      const currentChildren = Array.from(record.target.childNodes ?? []).filter(isCapturableDomNode)
      for (const added of Array.from(record.addedNodes ?? [])) {
        const node = captureDomNode(added)
        if (!node) continue
        const index = Math.max(0, currentChildren.indexOf(added))
        patches.push({ type: "insertNode", parentId: targetId, index, node })
      }
    }
  }
  return patches
}

export type LiveMutationObserver = {
  start(): void
  flush(): Promise<LiveTreePatch[]>
  disconnect(): void
}

export function createDomObserver(options: {
  root: Node
  resolveNodeId: (node: Node) => string | undefined
  MutationObserver?: typeof MutationObserver
}): LiveMutationObserver {
  const Observer = options.MutationObserver ?? globalThis.MutationObserver
  let queued: MutationRecord[] = []
  const observer = new Observer(records => { queued.push(...records) })
  return {
    start() {
      observer.observe(options.root, { subtree: true, childList: true, characterData: true, attributes: true })
    },
    async flush() {
      queued.push(...observer.takeRecords())
      const records = queued
      queued = []
      return mutationRecordsToPatches(records as unknown as MutationLike[], node =>
        options.resolveNodeId(node as unknown as Node))
    },
    disconnect() {
      observer.disconnect()
      queued = []
    },
  }
}

export const captureInsertedNode = (node: DomNodeLike): CaptureNode | undefined => captureDomNode(node)
