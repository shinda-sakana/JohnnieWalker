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
      versions: skill.versions.map(version => ({
        id: version.id,
        parentVersionId: version.parentVersionId,
        sourceUrl: version.sourceUrl,
        changeSummary: version.changeSummary,
        createdAt: version.createdAt,
      })),
    }))

  return (
    <section className="page-stack skills-page">
      <header className="page-heading">
        <div>
          <span className="eyebrow">Distilled packages</span>
          <h1>萃取知识 Skills</h1>
          <p>按域名管理完整 Markdown、渐进式 references、版本历史与内容变化。</p>
        </div>
        <span className="page-count">{skills.length} 个 Skills</span>
      </header>
      <KnowledgeSkillExplorer initialSkills={skills} />
    </section>
  )
}
