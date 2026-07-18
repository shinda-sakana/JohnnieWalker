"use client"
import { useEffect, useMemo, useState } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
type Version = {
  id: string
  parentVersionId: string | null
  sourceUrl: string
  changeSummary: string
  createdAt: number
}
type Skill = {
  id: string
  domain: string
  slug: string
  name: string
  summary: string
  currentVersionId: string
  versions: Version[]
}
type Detail = {
  version: Version & { files: Record<string, string>; expandedMarkdown: string }
  compareVersion: (Version & { expandedMarkdown: string }) | null
  diff: { value: string; type: "added" | "removed" | "unchanged" }[]
}
export function MarkdownDocument({ children }: { children: string }) {
  return (
    <article className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{ a: props => <a {...props} target="_blank" rel="noreferrer" /> }}
      >
        {children}
      </ReactMarkdown>
    </article>
  )
}
export function DiffView({ parts }: { parts: Detail["diff"] }) {
  return (
    <pre className="diff">
      {parts.map((part, index) => (
        <span className={`diff-${part.type}`} key={index}>
          {part.value}
        </span>
      ))}
    </pre>
  )
}
export function KnowledgeSkillExplorer({ initialSkills }: { initialSkills: Skill[] }) {
  const [selected, setSelected] = useState(initialSkills[0]?.id ?? ""),
    [version, setVersion] = useState(initialSkills[0]?.currentVersionId ?? ""),
    [compare, setCompare] = useState(""),
    [mode, setMode] = useState<"preview" | "source" | "diff">("preview"),
    [detail, setDetail] = useState<Detail | null>(null)
  const skill = useMemo(() => initialSkills.find(s => s.id === selected), [initialSkills, selected])
  useEffect(() => {
    if (!selected || !version) return
    const query = new URLSearchParams({ version })
    if (compare) query.set("compare", compare)
    fetch(`/api/domain-skills/${selected}?${query}`)
      .then(r => r.json())
      .then(setDetail)
  }, [selected, version, compare])
  function choose(id: string) {
    const next = initialSkills.find(s => s.id === id)
    setSelected(id)
    setVersion(next?.currentVersionId ?? "")
    setCompare("")
  }
  async function restore() {
    if (!detail || !confirm("恢复该版本并创建一个新版本？")) return
    await fetch(`/api/domain-skills/${selected}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ versionId: version }),
    })
    location.reload()
  }
  const domains = [...new Set(initialSkills.map(s => s.domain))]
  return (
    <div className="skill-browser">
      <aside>
        {domains.map(domain => (
          <div key={domain}>
            <b>{domain}</b>
            {initialSkills
              .filter(s => s.domain === domain)
              .map(item => (
                <button
                  className={selected === item.id ? "selected" : ""}
                  onClick={() => choose(item.id)}
                  key={item.id}
                >
                  {item.name}
                  <small>{item.summary}</small>
                </button>
              ))}
          </div>
        ))}
      </aside>
      <section className="panel skill-preview">
        {skill ? (
          <>
            <div className="row">
              <div>
                <h2>{skill.name}</h2>
                <p className="muted">
                  {skill.domain}/{skill.slug}
                </p>
              </div>
              <button className="secondary" onClick={restore}>
                恢复所选版本
              </button>
            </div>
            <div className="preview-toolbar">
              <select value={version} onChange={e => setVersion(e.target.value)}>
                {skill.versions.map(v => (
                  <option value={v.id} key={v.id}>
                    {new Date(v.createdAt).toLocaleString()} · {v.changeSummary}
                  </option>
                ))}
              </select>
              <select value={compare} onChange={e => setCompare(e.target.value)}>
                <option value="">对比父版本</option>
                {skill.versions
                  .filter(v => v.id !== version)
                  .map(v => (
                    <option value={v.id} key={v.id}>
                      对比 {new Date(v.createdAt).toLocaleString()}
                    </option>
                  ))}
              </select>
              {(["preview", "source", "diff"] as const).map(item => (
                <button
                  className={mode === item ? "active" : "secondary"}
                  onClick={() => setMode(item)}
                  key={item}
                >
                  {item === "preview"
                    ? "整篇预览"
                    : item === "source"
                      ? "源 Markdown"
                      : "版本 Diff"}
                </button>
              ))}
            </div>
            {detail && mode === "preview" && (
              <MarkdownDocument>{detail.version.expandedMarkdown}</MarkdownDocument>
            )}
            {detail && mode === "source" && (
              <pre className="source">
                {Object.entries(detail.version.files)
                  .map(([path, content]) => `--- ${path} ---\n${content}`)
                  .join("\n\n")}
              </pre>
            )}
            {detail && mode === "diff" && <DiffView parts={detail.diff} />}
            <p className="muted">
              来源：<a href={detail?.version.sourceUrl}>{detail?.version.sourceUrl}</a>
            </p>
          </>
        ) : (
          <p className="muted">尚无域名知识 Skill，请先从扩展蒸馏网页。</p>
        )}
      </section>
    </div>
  )
}
