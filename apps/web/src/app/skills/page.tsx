import { runtime } from "@/server/runtime"
import { ReviewButton, SkillActions } from "./actions"
export const dynamic = "force-dynamic"

export default function Skills() {
  const skills = runtime().db.listSkills()
  return (
    <>
      <div className="row">
        <div>
          <h1>个性化 Skills</h1>
          <p className="muted">由反馈持续演化，可编辑、停用并保留版本。</p>
        </div>
        <ReviewButton />
      </div>
      {skills.map(skill => (
        <section className="panel" key={skill.id} style={{ marginTop: 20 }}>
          <div className="row">
            <h2>{skill.name}</h2>
            <span className="tag">
              {skill.enabled ? "已启用" : "已停用"} · {skill.versions.length} 个版本
            </span>
          </div>
          <SkillActions
            id={skill.id}
            enabled={skill.enabled}
            content={skill.versions.find(v => v.id === skill.activeVersionId)?.content ?? ""}
            versions={skill.versions}
          />
          <p className="muted">最近更新：{skill.versions[0]?.rationale}</p>
        </section>
      ))}
      {!skills.length && (
        <p className="muted">提交喜欢或不喜欢反馈后运行复盘，即会生成第一个 Skill。</p>
      )}
    </>
  )
}
