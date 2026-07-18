import { runtime } from "@/server/runtime"
import { KnowledgeSkillExplorer } from "./preview"
export const dynamic = "force-dynamic"
export default function KnowledgeSkillsPage() {
  const skills = runtime()
    .db.listDomainSkills()
    .map(skill => ({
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
    }))
  return (
    <>
      <h1>萃取知识 Skills</h1>
      <p className="muted">按域名浏览完整 Markdown、渐进 references、版本与变化。</p>
      <KnowledgeSkillExplorer initialSkills={skills} />
    </>
  )
}
