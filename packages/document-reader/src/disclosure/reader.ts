import type { DistillationContext, SemanticRegion, SnapshotNode, SnapshotTree } from "../contracts"
import { classifyPage } from "../classifiers"
import { flattenNodes } from "../classifiers/signals"
import { parseRegions } from "../parsers"
import { createSnapshotSearch } from "../search"
import { decodeCursor, encodeCursor } from "./cursor"
import { escapeView, omission, renderNode } from "./render"

type ReaderOptions = {
  cursorSecret: string
  snapshotId?: string
  outlineRegionLimit?: number
  outlineCharLimit?: number
  childLimit?: number
  contentCharLimit?: number
}

function collectText(node: SnapshotNode): string {
  return [node.text, ...node.children.map(collectText)].filter(Boolean).join("\n")
}

export function createDocumentReader(snapshot: SnapshotTree, options: ReaderOptions) {
  const classification = snapshot.classification ?? classifyPage(snapshot)
  const semantic = parseRegions(snapshot, classification)
  const nodes = new Map(flattenNodes(snapshot).map(node => [node.id, node]))
  const disclosed = new Set<string>()
  const snapshotId = options.snapshotId ?? snapshot.root.id + ":" + snapshot.url
  const outlineRegionLimit = options.outlineRegionLimit ?? 40
  const outlineCharLimit = options.outlineCharLimit ?? 8_000
  const childLimit = options.childLimit ?? 30
  const contentCharLimit = options.contentCharLimit ?? 20_000
  const search = createSnapshotSearch(snapshot)
  const node = (id: string) => {
    const value = nodes.get(id)
    if (!value) throw new Error(`Snapshot node not found: ${id}`)
    return value
  }

  async function regionView(region: SemanticRegion) {
    const shown = region.nodeIds.slice(0, childLimit).map(id => renderNode(node(id), false))
    if (region.nodeIds.length > shown.length) {
      const cursor = await encodeCursor(
        { snapshotId, operation: "inspect", nodeId: region.id, offset: shown.length },
        options.cursorSecret,
      )
      shown.push(omission("node-limit", region.nodeIds.length - shown.length, cursor))
    }
    return `<region id="${region.id}" role="${region.role}" label="${escapeView(region.label)}" chars="${region.textChars}">${shown.join("\n")}</region>`
  }

  return {
    async getOutline() {
      const selected = semantic.regions.slice(0, outlineRegionLimit)
      const rendered = await Promise.all(selected.map(regionView))
      if (semantic.regions.length > selected.length)
        rendered.push(
          `<distill-omitted reason="region-limit" count="${semantic.regions.length - selected.length}" cursor="outline" />`,
        )
      const header = `<document type="${classification.kind}" confidence="${classification.confidence.toFixed(2)}">`
      const closing = "</document>"
      const view = `${header}\n${rendered.join("\n")}\n${closing}`
      if (view.length <= outlineCharLimit) return view
      const marker = `<distill-omitted reason="character-limit" count="${view.length - outlineCharLimit}" cursor="outline" />`
      return `${view.slice(0, Math.max(0, outlineCharLimit - marker.length))}${marker}`.slice(
        0,
        outlineCharLimit,
      )
    },

    async inspectRegion(regionId: string) {
      const region = semantic.regions.find(value => value.id === regionId)
      if (!region) throw new Error(`Semantic region not found: ${regionId}`)
      region.nodeIds.forEach(id => disclosed.add(id))
      return regionView(region)
    },

    async listChildren(nodeId: string, requestedLimit = childLimit, cursor?: string) {
      const parent = node(nodeId)
      const limit = Math.max(1, Math.min(requestedLimit, childLimit))
      const offset = cursor
        ? (
            await decodeCursor(cursor, options.cursorSecret, {
              snapshotId,
              operation: "children",
              nodeId,
            })
          ).offset
        : 0
      const selected = parent.children.slice(offset, offset + limit)
      selected.forEach(child => disclosed.add(child.id))
      const nextOffset = offset + selected.length
      const omittedCount = Math.max(0, parent.children.length - nextOffset)
      const nextCursor = omittedCount
        ? await encodeCursor(
            { snapshotId, operation: "children", nodeId, offset: nextOffset },
            options.cursorSecret,
          )
        : undefined
      const parts = selected.map(child => renderNode(child))
      if (nextCursor) parts.push(omission("child-limit", omittedCount, nextCursor))
      return { view: parts.join("\n"), cursor: nextCursor, omittedCount }
    },

    async readContent(nodeId: string, requestedChars = contentCharLimit, cursor?: string) {
      const target = node(nodeId)
      const limit = Math.max(1, Math.min(requestedChars, contentCharLimit))
      const offset = cursor
        ? (
            await decodeCursor(cursor, options.cursorSecret, {
              snapshotId,
              operation: "content",
              nodeId,
            })
          ).offset
        : 0
      const content = collectText(target)
      const value = content.slice(offset, offset + limit)
      disclosed.add(nodeId)
      const nextOffset = offset + value.length
      const nextCursor =
        nextOffset < content.length
          ? await encodeCursor(
              { snapshotId, operation: "content", nodeId, offset: nextOffset },
              options.cursorSecret,
            )
          : undefined
      return {
        content: value,
        cursor: nextCursor,
        omittedChars: Math.max(0, content.length - nextOffset),
      }
    },

    searchSnapshot(query: string, roles?: string[], limit?: number) {
      return search(query, roles, limit)
    },

    getMetadata() {
      return { ...snapshot.metadata, title: snapshot.title, url: snapshot.url, classification }
    },

    async finishReading(nodeIds: string[], _rationale: string): Promise<DistillationContext> {
      for (const id of nodeIds)
        if (!disclosed.has(id)) throw new Error(`Node ${id} was not disclosed`)
      const evidence = nodeIds.map(id => {
        const target = node(id)
        return { nodeId: id, role: target.role, content: collectText(target) }
      })
      const inaccessible = flattenNodes(snapshot)
        .filter(value =>
          value.boundary?.kind === "shadow"
            ? value.boundary.mode === "closed-unavailable"
            : value.boundary?.kind === "frame" && value.boundary.status !== "captured",
        )
        .map(value => ({
          nodeId: value.id,
          reason:
            value.boundary?.kind === "shadow"
              ? value.boundary.mode
              : (value.boundary?.status ?? "unavailable"),
        }))
      return { title: snapshot.title, url: snapshot.url, classification, evidence, inaccessible }
    },
  }
}
