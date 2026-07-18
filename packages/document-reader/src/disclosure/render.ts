import type { SnapshotNode } from "../contracts"

export function escapeView(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

export function renderNode(node: SnapshotNode, includeText = true) {
  const attributes = [
    `id="${escapeView(node.id)}"`,
    node.role ? `role="${escapeView(node.role)}"` : "",
    node.label ? `label="${escapeView(node.label)}"` : "",
    `children="${node.stats.childCount}"`,
    `chars="${node.stats.textChars}"`,
  ]
    .filter(Boolean)
    .join(" ")
  const content = includeText && node.text ? escapeView(node.text) : ""
  return `<${node.tag} ${attributes}>${content}</${node.tag}>`
}

export function omission(reason: string, count: number, cursor: string) {
  return `<distill-omitted reason="${reason}" count="${count}" cursor="${cursor}" />`
}
