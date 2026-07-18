import {
  captureDocumentSchema,
  type CaptureDocument,
  type CaptureNode,
  type SnapshotNode,
  type SnapshotTree,
} from "../contracts"

const excludedTags = new Set(["script", "style", "noscript", "template"])
const semanticRoles: Record<string, string> = {
  header: "banner",
  nav: "navigation",
  main: "main",
  article: "article",
  aside: "complementary",
  footer: "contentinfo",
  dialog: "dialog",
}
const allowedAttributes = new Set([
  "href",
  "src",
  "alt",
  "title",
  "role",
  "datetime",
  "itemprop",
  "content",
  "duration",
  "poster",
])

function safeAttributes(attributes: Record<string, string> | undefined) {
  return Object.fromEntries(
    Object.entries(attributes ?? {}).filter(
      ([name]) =>
        allowedAttributes.has(name.toLowerCase()) || name.toLowerCase().startsWith("aria-"),
    ),
  )
}

function normalizeText(text: string | undefined) {
  const normalized = text?.replace(/\s+/g, " ").trim()
  return normalized || undefined
}

function convert(node: CaptureNode, path: number[]): SnapshotNode | undefined {
  const tag = node.tag.toLowerCase()
  if (excludedTags.has(tag)) return undefined
  const attributes = safeAttributes(node.attributes)
  const children = (node.children ?? [])
    .map((child, index) => convert(child, [...path, index]))
    .filter((child): child is SnapshotNode => Boolean(child))
  const text =
    tag === "input" || tag === "textarea" || tag === "select" ? undefined : normalizeText(node.text)
  const role = node.role ?? attributes.role ?? semanticRoles[tag]
  const label =
    attributes["aria-label"] ?? attributes.title ?? (tag.match(/^h[1-6]$/) ? text : undefined)
  const textChars =
    (text?.length ?? 0) + children.reduce((total, child) => total + child.stats.textChars, 0)
  return {
    id: `n-${path.join("-") || "root"}`,
    tag,
    role,
    label,
    text,
    attributes,
    boundary: node.boundary,
    children,
    stats: { childCount: children.length, textChars },
  }
}

export function buildSnapshot(input: CaptureDocument): SnapshotTree {
  const capture = captureDocumentSchema.parse(input)
  const root = convert(capture.root, [])
  if (!root) throw new Error("Document root cannot be excluded")
  let nodeCount = 0
  const count = (node: SnapshotNode) => {
    nodeCount++
    node.children.forEach(count)
  }
  count(root)
  return {
    version: 1,
    title: capture.title,
    url: capture.url,
    description: capture.description,
    metadata: capture.metadata,
    root,
    stats: { nodeCount, textChars: root.stats.textChars },
  }
}
