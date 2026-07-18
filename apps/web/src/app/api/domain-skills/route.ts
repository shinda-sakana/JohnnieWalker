import { runtime } from "@/server/runtime"
import { createLineDiff, expandReferences, normalizeDomain } from "@/server/skill-documents"
import { failure, json, OPTIONS } from "../_response"
export { OPTIONS }
function present(skill: any) {
  const current = skill.currentVersion,
    parent = current.parentVersionId
      ? skill.versions.find((v: any) => v.id === current.parentVersionId)
      : undefined
  return {
    id: skill.id,
    domain: skill.domain,
    slug: skill.slug,
    name: skill.name,
    summary: skill.summary,
    currentVersionId: skill.currentVersionId,
    files: current.files,
    markdown: current.files["SKILL.md"],
    expandedMarkdown: expandReferences(current.files),
    latestDiff: createLineDiff(
      parent ? expandReferences(parent.files) : "",
      expandReferences(current.files),
    ),
    versions: skill.versions.map((v: any) => ({
      id: v.id,
      parentVersionId: v.parentVersionId,
      sourceUrl: v.sourceUrl,
      changeSummary: v.changeSummary,
      createdAt: v.createdAt,
    })),
  }
}
export function GET(request: Request) {
  try {
    const query = new URL(request.url).searchParams,
      url = query.get("url"),
      domain = query.get("domain") ?? (url ? normalizeDomain(url) : undefined)
    return json({ domain, skills: runtime().db.listDomainSkills(domain).map(present) })
  } catch (e) {
    return failure(e)
  }
}
