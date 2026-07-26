export type TrieNode = {
  id: string
  terminal: boolean
  bestRank: number
  children: Map<string, TrieNode>
}

export type CompressedEdge = {
  id: string
  text: string
  endpoint: TrieNode
  bestRank: number
}

export type CompleteCandidate = {
  id: string
  text: string
  endpoint: TrieNode
  bestRank: number
}

const node = (id: string): TrieNode => ({
  id,
  terminal: false,
  bestRank: Number.POSITIVE_INFINITY,
  children: new Map(),
})

const childId = (parent: TrieNode, character: string) =>
  `${parent.id}/${encodeURIComponent(character)}`

function insert(root: TrieNode, candidate: string, rank: number) {
  let current = root
  current.bestRank = Math.min(current.bestRank, rank)
  for (const character of Array.from(candidate)) {
    let child = current.children.get(character)
    if (!child) {
      child = node(childId(current, character))
      current.children.set(character, child)
    }
    child.bestRank = Math.min(child.bestRank, rank)
    current = child
  }
  current.terminal = true
}

export function buildTrie(candidates: string[]) {
  const root = node("root")
  candidates.forEach((candidate, rank) => insert(root, candidate, rank))
  return root
}

export function listCompressedEdges(root: TrieNode): CompressedEdge[] {
  return [...root.children.entries()]
    .map(([first, firstNode]) => {
      let text = first
      let endpoint = firstNode
      while (!endpoint.terminal && endpoint.children.size === 1) {
        const [character, child] = endpoint.children.entries().next().value as [string, TrieNode]
        text += character
        endpoint = child
      }
      return {
        id: endpoint.id,
        text,
        endpoint,
        bestRank: firstNode.bestRank,
      }
    })
    .sort(
      (left, right) =>
        Array.from(right.text).length - Array.from(left.text).length ||
        left.bestRank - right.bestRank ||
        left.text.localeCompare(right.text),
    )
}

export function listCompleteCandidates(root: TrieNode): CompleteCandidate[] {
  const candidates: CompleteCandidate[] = []

  const visit = (current: TrieNode, text: string) => {
    if (current.terminal && text)
      candidates.push({
        id: current.id,
        text,
        endpoint: current,
        bestRank: current.bestRank,
      })
    for (const [character, child] of current.children) visit(child, text + character)
  }

  visit(root, "")
  return candidates.sort(
    (left, right) =>
      Array.from(right.text).length - Array.from(left.text).length ||
      left.bestRank - right.bestRank ||
      left.text.localeCompare(right.text),
  )
}

export function selectCandidate(root: TrieNode, candidateId: string) {
  const candidate = listCompleteCandidates(root).find(item => item.id === candidateId)
  if (!candidate) throw new Error("Completion trie candidate not found")
  return { insertedText: candidate.text, root: candidate.endpoint }
}

export function selectEdge(root: TrieNode, edgeId: string) {
  const edge = listCompressedEdges(root).find(candidate => candidate.id === edgeId)
  if (!edge) throw new Error("Completion trie edge not found")
  return { insertedText: edge.text, root: edge.endpoint }
}

export function consumeText(
  root: TrieNode,
  text: string,
): { matched: true; root: TrieNode } | { matched: false } {
  if (!text) return { matched: false }
  let current = root
  for (const character of Array.from(text)) {
    const child = current.children.get(character)
    if (!child) return { matched: false }
    current = child
  }
  return { matched: true, root: current }
}

export const needsExpansion = (root: TrieNode) =>
  root.terminal || root.children.size !== 1

function clone(root: TrieNode): TrieNode {
  return {
    id: root.id,
    terminal: root.terminal,
    bestRank: root.bestRank,
    children: new Map(
      [...root.children].map(([character, child]) => [character, clone(child)]),
    ),
  }
}

export function mergeCandidates(root: TrieNode, candidates: string[]) {
  const merged = clone(root)
  candidates.forEach((candidate, rank) => insert(merged, candidate, rank))
  return merged
}
