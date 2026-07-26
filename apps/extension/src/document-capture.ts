import type { CaptureDocument, CaptureNode, LiveTreeState } from "@browser-distill/document-reader"

export type DomNodeLike = {
  nodeType: number
  nodeValue?: string | null
  tagName?: string
  childNodes?: ArrayLike<DomNodeLike>
  attributes?: ArrayLike<{ name: string; value: string }>
  shadowRoot?: DomNodeLike | null
  contentDocument?: { documentElement?: DomNodeLike | null } | null
  src?: string
  value?: string
  parentNode?: DomNodeLike | null
}

const excluded = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"])

export function captureDomNode(
  node: DomNodeLike,
  closedRootFor: ((host: DomNodeLike) => DomNodeLike | undefined) | undefined = () => undefined,
  maximumDepth = Number.POSITIVE_INFINITY,
  depth = 0,
): CaptureNode | undefined {
  if (node.nodeType === 3) {
    const text = node.nodeValue?.replace(/\s+/g, " ").trim()
    return text ? { tag: "#text", text } : undefined
  }
  if (node.nodeType !== 1 || !node.tagName || excluded.has(node.tagName.toUpperCase()))
    return undefined
  const tag = node.tagName.toLowerCase()
  const attributes = Object.fromEntries(
    Array.from(node.attributes ?? [])
      .filter(
        attribute =>
          !attribute.name.toLowerCase().startsWith("on") &&
          attribute.name.toLowerCase() !== "value",
      )
      .map(attribute => [attribute.name, attribute.value]),
  )
  if (tag === "iframe") {
    try {
      const documentElement = node.contentDocument?.documentElement
      if (documentElement) {
        const content = depth < maximumDepth
          ? captureDomNode(documentElement, closedRootFor, maximumDepth, depth + 1)
          : undefined
        return {
          tag,
          attributes,
          boundary: { kind: "frame", status: "captured", source: node.src },
          children: content ? [content] : [],
        }
      }
    } catch {
      // The explicit boundary below preserves inaccessible frame structure.
    }
    return {
      tag,
      attributes,
      boundary: { kind: "frame", status: "cross-origin-unavailable", source: node.src },
    }
  }
  const children = depth < maximumDepth ? Array.from(node.childNodes ?? [])
    .map(child => captureDomNode(child, closedRootFor, maximumDepth, depth + 1))
    .filter((child): child is CaptureNode => Boolean(child))
    : []
  const root = node.shadowRoot ?? closedRootFor?.(node)
  if (root && depth < maximumDepth) {
    const capturedRoot = captureDomNode(root, closedRootFor, maximumDepth, depth + 1)
    children.push({
      tag: "shadow-root",
      boundary: { kind: "shadow", mode: node.shadowRoot ? "open" : "closed-captured" },
      children: capturedRoot?.children ?? (capturedRoot ? [capturedRoot] : []),
    })
  }
  return { tag, attributes, children }
}

export const isCapturableDomNode = (node: DomNodeLike) => {
  if (node.nodeType === 3) return Boolean(node.nodeValue?.replace(/\s+/g, " ").trim())
  return node.nodeType === 1 && Boolean(node.tagName) && !excluded.has(node.tagName!.toUpperCase())
}

export function domPathForNode(node: DomNodeLike, root: DomNodeLike): number[] | undefined {
  const path: number[] = []
  let current: DomNodeLike | null | undefined = node
  while (current && current !== root) {
    const parent: DomNodeLike | null | undefined = current.parentNode
    if (!parent) return undefined
    const siblings = Array.from(parent.childNodes ?? ([] as DomNodeLike[])) as DomNodeLike[]
    const capturedSiblings = siblings.filter(isCapturableDomNode)
    const index = capturedSiblings.indexOf(current)
    if (index < 0) return undefined
    path.unshift(index)
    current = parent
  }
  return current === root ? path : undefined
}

export function captureDocumentFromDom(documentObject: Document, maximumDepth = 3): CaptureDocument {
  const root = captureDomNode(documentObject.body, undefined, maximumDepth)
  if (!root) throw new Error("This page has no capturable content")
  return {
    title: documentObject.title || "Document",
    url: documentObject.location.href,
    description: documentObject.querySelector<HTMLMetaElement>('meta[name="description"]')?.content,
    metadata: {},
    root,
  }
}

export function captureDocumentFromLiveTree(state: LiveTreeState): CaptureDocument {
  const visit = (nodeId: string): CaptureNode => {
    const node = state.nodes[nodeId]
    if (!node) throw new Error(`Live tree references missing node ${nodeId}`)
    return {
      tag: node.tag,
      attributes: node.attributes,
      ...(node.boundary ? { boundary: node.boundary } : {}),
      ...(node.directText ? { text: node.directText } : {}),
      children: node.childIds.map(visit),
    }
  }
  return {
    title: state.title,
    url: state.url,
    metadata: { liveTreeId: state.treeId, liveTreeVersion: state.version },
    root: visit(state.rootId),
  }
}

export async function captureCurrentDocument(): Promise<CaptureDocument> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab.id) throw new Error("No active tab")
  try {
    const response = await chrome.runtime.sendMessage({ type: "live-tree-export-active", tabId: tab.id }) as
      { ok?: boolean; value?: LiveTreeState }
    if (response?.ok && response.value) return captureDocumentFromLiveTree(response.value)
  } catch {
    // A tab opened before the content script was installed has no live tree yet.
  }
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id, allFrames: false },
    world: "MAIN",
    func: () => {
      const roots = (window as any)[Symbol.for("browser-distill.closed-roots")] as
        WeakMap<Element, ShadowRoot> | undefined
      const visit = (node: Node): any => {
        if (node.nodeType === Node.TEXT_NODE) {
          const text = node.nodeValue?.replace(/\s+/g, " ").trim()
          return text ? { tag: "#text", text } : undefined
        }
        if (!(node instanceof Element)) return undefined
        const tag = node.tagName.toLowerCase()
        if (["script", "style", "noscript", "template"].includes(tag)) return undefined
        const style = getComputedStyle(node)
        if (
          (node instanceof HTMLElement && node.hidden) ||
          node.getAttribute("aria-hidden") === "true" ||
          style.display === "none" ||
          style.visibility === "hidden"
        )
          return undefined
        const attributes = Object.fromEntries(
          Array.from(node.attributes)
            .filter(attribute => !attribute.name.startsWith("on") && attribute.name !== "value")
            .map(attribute => [attribute.name, attribute.value]),
        )
        if (node instanceof HTMLIFrameElement) {
          try {
            const child = node.contentDocument?.documentElement
            if (child)
              return {
                tag,
                attributes,
                boundary: { kind: "frame", status: "captured", source: node.src },
                children: [visit(child)].filter(Boolean),
              }
          } catch {}
          return {
            tag,
            attributes,
            boundary: { kind: "frame", status: "cross-origin-unavailable", source: node.src },
          }
        }
        const children = Array.from(node.childNodes).map(visit).filter(Boolean)
        const root = node.shadowRoot ?? roots?.get(node)
        if (root)
          children.push({
            tag: "shadow-root",
            boundary: { kind: "shadow", mode: node.shadowRoot ? "open" : "closed-captured" },
            children: Array.from(root.childNodes).map(visit).filter(Boolean),
          })
        else if (tag.includes("-"))
          children.push({
            tag: "shadow-root",
            boundary: { kind: "shadow", mode: "closed-unavailable" },
          })
        return { tag, attributes, children }
      }
      const metadata: Record<string, unknown> = {}
      const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
      const openGraphType = document.querySelector<HTMLMetaElement>(
        'meta[property="og:type"]',
      )?.content
      if (canonical) metadata.canonical = canonical
      if (openGraphType) metadata.openGraphType = openGraphType
      const jsonLdTypes: string[] = []
      for (const script of document.querySelectorAll<HTMLScriptElement>(
        'script[type="application/ld+json"]',
      ))
        try {
          const value = JSON.parse(script.textContent ?? "")
          const values = Array.isArray(value) ? value : [value]
          for (const item of values)
            if (typeof item?.["@type"] === "string") jsonLdTypes.push(item["@type"])
        } catch {}
      if (jsonLdTypes.length) metadata.jsonLdTypes = jsonLdTypes
      return {
        title: document.title,
        url: location.href,
        description: document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content,
        metadata,
        root: visit(document.body),
      }
    },
  })
  if (!result?.root) throw new Error("This page has no capturable content")
  return result as CaptureDocument
}
