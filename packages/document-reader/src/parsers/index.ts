import type { PageClassification, SemanticDocument, SnapshotNode, SnapshotTree } from "../contracts"
import { flattenNodes } from "../classifiers/signals"
import { region } from "./regions"

function matches(nodes: SnapshotNode[], predicate: (node: SnapshotNode) => boolean) {
  return nodes.filter(predicate)
}

export function parseRegions(
  tree: SnapshotTree,
  classification: PageClassification,
): SemanticDocument {
  const nodes = flattenNodes(tree)
  const byRole = (role: string) => matches(nodes, node => node.role === role)
  const byTag = (...tags: string[]) => matches(nodes, node => tags.includes(node.tag))
  const regions = []

  if (classification.family === "article") {
    regions.push(
      region("title", byTag("h1")),
      region("body", byTag("article", "main")),
      region("comments", byRole("comments")),
    )
  } else if (classification.family === "media") {
    regions.push(
      region("media", byTag("video", "audio")),
      region("transcript", byRole("transcript")),
      region("comments", byRole("comments")),
    )
  } else if (classification.kind === "qa") {
    regions.push(
      region("question", byTag("main", "h1")),
      region("answers", byRole("answer")),
      region("comments", byRole("comments")),
    )
  } else if (classification.family === "community") {
    regions.push(
      region("discussion", byTag("main", "article")),
      region("comments", byRole("comments")),
    )
  } else if (classification.kind === "product" || classification.kind === "reviews") {
    regions.push(
      region("product", byTag("main", "h1")),
      region("specifications", byRole("specifications")),
      region("reviews", byRole("reviews")),
    )
  } else if (classification.family === "commerce") {
    regions.push(region("items", byRole("result")), region("main", byTag("main")))
  } else if (classification.family === "developer") {
    regions.push(
      region("readme", byRole("readme")),
      region("tree", byRole("tree")),
      region("discussion", [...byRole("comments"), ...byRole("discussion")]),
    )
  } else if (classification.kind === "search") {
    regions.push(region("results", byRole("result")), region("main", byTag("main")))
  } else if (classification.family === "application") {
    regions.push(
      region("navigation", byTag("nav")),
      region("workspace", [...byRole("dashboard"), ...byTag("main")]),
    )
  } else {
    for (const node of nodes) {
      const role = node.role
      if (
        role &&
        [
          "banner",
          "navigation",
          "main",
          "article",
          "complementary",
          "contentinfo",
          "dialog",
        ].includes(role)
      )
        regions.push(region(role, [node], node.label ?? role))
    }
  }

  return {
    classification,
    regions: regions.filter((value): value is NonNullable<typeof value> => Boolean(value)),
  }
}
