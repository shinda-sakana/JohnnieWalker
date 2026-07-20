export type FileTreeNode = {
  name: string
  path: string
  type: "directory" | "file"
  children?: FileTreeNode[]
}

function sortNodes(nodes: FileTreeNode[]) {
  nodes.sort((left, right) => {
    if (left.path === "SKILL.md") return -1
    if (right.path === "SKILL.md") return 1
    if (left.type !== right.type) return left.type === "directory" ? -1 : 1
    return left.name.localeCompare(right.name)
  })
  nodes.forEach(node => node.children && sortNodes(node.children))
  return nodes
}

export function buildFileTree(files: Record<string, string>) {
  const root: FileTreeNode[] = []
  for (const path of Object.keys(files)) {
    let nodes = root
    const parts = path.split("/")
    parts.forEach((name, index) => {
      const nodePath = parts.slice(0, index + 1).join("/")
      let node = nodes.find(item => item.name === name)
      if (!node) {
        node = {
          name,
          path: nodePath,
          type: index === parts.length - 1 ? "file" : "directory",
          ...(index < parts.length - 1 ? { children: [] } : {}),
        }
        nodes.push(node)
      }
      nodes = node.children ?? []
    })
  }
  return sortNodes(root)
}

export function defaultDocument(files: Record<string, string>) {
  if (files["SKILL.md"] !== undefined) return "SKILL.md"
  return Object.keys(files).sort()[0] ?? ""
}

export function ancestorDirectories(path: string) {
  const parts = path.split("/").slice(0, -1)
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"))
}

export function filterSkillsByDomain<T extends { domain: string }>(skills: T[], domain: string) {
  return domain === "all" ? skills : skills.filter(skill => skill.domain === domain)
}

export function selectSkillForDomain<T extends { id: string; domain: string }>(
  skills: T[],
  domain: string,
  selected: string,
) {
  const visible = filterSkillsByDomain(skills, domain)
  return visible.some(skill => skill.id === selected) ? selected : (visible[0]?.id ?? "")
}

const fencedReference = /```distill:ref\s*\n([^\n`]+)\s*\n```/g
const linkedReference = /^[ \t]*(?:>[ \t]*)?\[distill:ref\]\(([^)\n]+)\)[ \t]*$/gm
const quotedReference = /^[ \t]*>[ \t]*distill:ref[ \t]+(\S+\.md)[ \t]*$/gm

function referenceLink(raw: string) {
  const path = raw.trim()
  return `[distill:ref ${path}](distill-ref:${encodeURIComponent(path)})`
}

export function prepareMarkdownReferences(markdown: string) {
  return markdown
    .replace(fencedReference, (_, raw) => referenceLink(String(raw)))
    .replace(linkedReference, (_, raw) => referenceLink(String(raw)))
    .replace(quotedReference, (_, raw) => referenceLink(String(raw)))
}

export function resolveSkillDocumentLink(
  href: string,
  currentPath: string,
  files: Record<string, string>,
) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("#")) return null
  const cleanHref = href.split(/[?#]/, 1)[0].replaceAll("\\", "/")
  if (!cleanHref.endsWith(".md") || cleanHref.startsWith("/")) return null
  const parts = currentPath.split("/").slice(0, -1)
  for (const part of cleanHref.split("/")) {
    if (!part || part === ".") continue
    if (part === "..") {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(part)
  }
  const path = parts.join("/")
  return files[path] !== undefined ? path : null
}

export function decodeDistillReference(href?: string) {
  if (!href?.startsWith("distill-ref:")) return null
  try {
    return decodeURIComponent(href.slice("distill-ref:".length))
  } catch {
    return null
  }
}
