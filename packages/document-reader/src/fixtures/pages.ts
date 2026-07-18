import { buildSnapshot } from "../snapshot/build"
import type { CaptureNode, SnapshotTree } from "../contracts"

function page(
  title: string,
  metadata: Record<string, unknown>,
  children: CaptureNode[],
): SnapshotTree {
  return buildSnapshot({
    title,
    url: `https://example.com/${title.toLowerCase().replace(/\s+/g, "-")}`,
    metadata,
    root: { tag: "body", children },
  })
}

export const pageFixtures = {
  article: page("Article", { jsonLdTypes: ["Article"] }, [
    {
      tag: "article",
      children: [
        { tag: "h1", text: "Article title" },
        { tag: "p", text: "Long body" },
      ],
    },
    { tag: "section", role: "comments", attributes: { "aria-label": "Comments" }, children: [] },
  ]),
  video: page("Video", { openGraphType: "video.other" }, [
    { tag: "video", attributes: { duration: "120" } },
    {
      tag: "section",
      role: "transcript",
      attributes: { "aria-label": "Transcript" },
      children: [{ tag: "p", text: "Spoken words" }],
    },
    { tag: "section", role: "comments", attributes: { "aria-label": "Comments" } },
  ]),
  qa: page("Question", { jsonLdTypes: ["QAPage"] }, [
    {
      tag: "main",
      children: [
        { tag: "h1", text: "How does this work?" },
        { tag: "article", role: "answer", text: "An answer" },
      ],
    },
  ]),
  product: page("Product", { jsonLdTypes: ["Product"] }, [
    {
      tag: "main",
      children: [
        { tag: "h1", text: "A product" },
        { tag: "table", role: "specifications", text: "Size Large" },
      ],
    },
    { tag: "section", role: "reviews", attributes: { "aria-label": "Reviews" } },
  ]),
  repository: page("Repository", { pathHint: "/owner/repo", platformHint: "repository" }, [
    {
      tag: "main",
      children: [
        { tag: "article", role: "readme", text: "README" },
        { tag: "nav", role: "tree", text: "src" },
      ],
    },
  ]),
  search: page("Search", { jsonLdTypes: ["SearchResultsPage"] }, [
    {
      tag: "main",
      children: Array.from({ length: 5 }, (_, index) => ({
        tag: "article",
        role: "result",
        text: `Result ${index}`,
      })),
    },
  ]),
  saas: page("Dashboard", { applicationName: "Analytics" }, [
    { tag: "nav", text: "Workspace navigation" },
    { tag: "main", children: [{ tag: "section", role: "dashboard", text: "Metrics" }] },
  ]),
  generic: page("Plain page", {}, [
    { tag: "header", text: "Header" },
    { tag: "main", text: "Plain content" },
  ]),
}
