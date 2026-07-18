import type { PageClassification, PageKind, SnapshotTree } from "../contracts"
import { flattenNodes, searchableSnapshot } from "./signals"

type Family = PageClassification["family"]
type Rule = {
  kind: PageKind
  family: Family
  patterns: RegExp[]
  tags?: string[]
  roles?: string[]
}

const rules: Rule[] = [
  {
    kind: "video",
    family: "media",
    patterns: [/video\.other/, /videoobject/],
    tags: ["video"],
    roles: ["transcript"],
  },
  { kind: "audio", family: "media", patterns: [/audioobject/, /podcast/], tags: ["audio"] },
  { kind: "qa", family: "community", patterns: [/qapage/, /acceptedanswer/], roles: ["answer"] },
  { kind: "forum", family: "community", patterns: [/discussionforum/, /forum/] },
  {
    kind: "product",
    family: "commerce",
    patterns: [/"product"/, /offers/, /pricecurrency/],
    roles: ["specifications"],
  },
  { kind: "reviews", family: "commerce", patterns: [/review/, /ratingvalue/], roles: ["reviews"] },
  {
    kind: "repository",
    family: "developer",
    patterns: [/platformhint[^}]*repository/, /\/owner\/repo/],
    roles: ["readme", "tree"],
  },
  { kind: "pull-request", family: "developer", patterns: [/pull request/, /merge request/] },
  { kind: "issue", family: "developer", patterns: [/issue tracker/, /issue discussion/] },
  {
    kind: "search",
    family: "information",
    patterns: [/searchresultspage/, /search results/],
    roles: ["result"],
  },
  { kind: "job", family: "information", patterns: [/jobposting/] },
  { kind: "real-estate", family: "information", patterns: [/real estate/, /floor area/] },
  { kind: "course", family: "information", patterns: [/courseinstance/, /syllabus/] },
  { kind: "travel", family: "information", patterns: [/touristattraction/, /travel guide/] },
  {
    kind: "dashboard",
    family: "application",
    patterns: [/applicationname/, /analytics/],
    roles: ["dashboard"],
  },
  { kind: "admin", family: "application", patterns: [/admin panel/, /administration/] },
  { kind: "api-docs", family: "article", patterns: [/openapi/, /api reference/] },
  { kind: "technical-docs", family: "article", patterns: [/techarticle/, /documentation/] },
  { kind: "paper", family: "article", patterns: [/scholarlyarticle/, /citation/] },
  { kind: "encyclopedia", family: "article", patterns: [/encyclopedicarticle/] },
  { kind: "news", family: "article", patterns: [/newsarticle/] },
  { kind: "blog", family: "article", patterns: [/article/, /blogposting/], tags: ["article"] },
]

export function classifyPage(tree: SnapshotTree): PageClassification {
  const haystack = searchableSnapshot(tree)
  const nodes = flattenNodes(tree)
  const candidates = rules.map(rule => {
    const signals: PageClassification["signals"] = []
    for (const pattern of rule.patterns)
      if (pattern.test(haystack))
        signals.push({ name: "metadata-or-text", weight: 0.7, evidence: pattern.source })
    for (const tag of rule.tags ?? [])
      if (nodes.some(node => node.tag === tag))
        signals.push({ name: "element", weight: 0.35, evidence: tag })
    for (const role of rule.roles ?? [])
      if (nodes.some(node => node.role === role))
        signals.push({ name: "semantic-role", weight: 0.35, evidence: role })
    return {
      rule,
      signals,
      score: Math.min(
        0.99,
        signals.reduce((sum, signal) => sum + signal.weight, 0),
      ),
    }
  })
  candidates.sort((left, right) => right.score - left.score)
  const best = candidates[0]
  if (!best || best.score < 0.55)
    return { kind: "generic", family: "generic", confidence: 0.5, signals: [] }
  return {
    kind: best.rule.kind,
    family: best.rule.family,
    confidence: best.score,
    signals: best.signals,
  }
}
