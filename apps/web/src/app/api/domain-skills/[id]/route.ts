import { z } from "zod"
import { resolve } from "node:path"
import { runtime } from "@/server/runtime"
import { createLineDiff, expandReferences, materializeSkill } from "@/server/skill-documents"
import { failure, json, OPTIONS } from "../../_response"
export { OPTIONS }
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params,
      skill = runtime().db.getDomainSkillById(id)
    if (!skill) throw new Error("Domain skill not found")
    const query = new URL(request.url).searchParams,
      versionId = query.get("version") ?? skill.currentVersionId,
      compareId =
        query.get("compare") ?? skill.versions.find(v => v.id === versionId)?.parentVersionId,
      version = skill.versions.find(v => v.id === versionId)
    if (!version) throw new Error("Domain skill version not found")
    const compare = compareId ? skill.versions.find(v => v.id === compareId) : undefined
    return json({
      skill: {
        id: skill.id,
        domain: skill.domain,
        slug: skill.slug,
        name: skill.name,
        summary: skill.summary,
        currentVersionId: skill.currentVersionId,
        versions: skill.versions.map(v => ({
          id: v.id,
          parentVersionId: v.parentVersionId,
          sourceUrl: v.sourceUrl,
          changeSummary: v.changeSummary,
          createdAt: v.createdAt,
        })),
      },
      version: { ...version, expandedMarkdown: expandReferences(version.files) },
      compareVersion: compare
        ? { ...compare, expandedMarkdown: expandReferences(compare.files) }
        : null,
      diff: createLineDiff(
        compare ? expandReferences(compare.files) : "",
        expandReferences(version.files),
      ),
    })
  } catch (e) {
    return failure(e)
  }
}
const restoreSchema = z.object({ versionId: z.string().min(1) })
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params,
      { versionId } = restoreSchema.parse(await request.json()),
      activeRuntime = runtime(),
      db = activeRuntime.db,
      result = db.restoreDomainSkillVersion(id, versionId)
    if (result.changed) activeRuntime.notifySkillCommitted()
    try {
      await materializeSkill(
        resolve(process.cwd(), "data/skills"),
        result.skill.domain,
        result.skill.slug,
        result.skill.currentVersion.files,
      )
    } catch (error) {
      console.error("Failed to materialize committed domain skill restore", error)
    }
    return json({ skillId: id, versionId: result.version?.id, changed: result.changed })
  } catch (e) {
    return failure(e)
  }
}
