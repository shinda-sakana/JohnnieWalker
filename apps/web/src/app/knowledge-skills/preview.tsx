"use client"

import CodeMirror from "@uiw/react-codemirror"
import { markdown } from "@codemirror/lang-markdown"
import { useEffect, useMemo, useRef, useState } from "react"
import ReactMarkdown, { defaultUrlTransform } from "react-markdown"
import remarkGfm from "remark-gfm"
import {
  ancestorDirectories,
  buildFileTree,
  decodeDistillReference,
  defaultDocument,
  prepareMarkdownReferences,
  resolveSkillDocumentLink,
  type FileTreeNode,
} from "./skill-browser"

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

function openDirectoriesFor(path: string) {
  return new Set(ancestorDirectories(path))
}

export function MarkdownDocument({
  children,
  currentPath,
  files,
  onOpen,
}: {
  children: string
  currentPath: string
  files: Record<string, string>
  onOpen: (path: string) => void
}) {
  return (
    <article className="markdown skill-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={url => (url.startsWith("distill-ref:") ? url : defaultUrlTransform(url))}
        components={{
          a: ({ href, children: label, ...props }) => {
            const reference = decodeDistillReference(href)
            if (reference) {
              const exists = files[reference] !== undefined
              return (
                <button
                  className={`distill-reference ${exists ? "" : "missing"}`}
                  disabled={!exists}
                  onClick={() => exists && onOpen(reference)}
                  type="button"
                >
                  <span>引用文档</span>
                  <strong>{reference}</strong>
                  <small>{exists ? "打开文档 →" : "目标文档不存在"}</small>
                </button>
              )
            }
            const internal = href ? resolveSkillDocumentLink(href, currentPath, files) : null
            return internal ? (
              <a
                {...props}
                href={href}
                onClick={event => {
                  event.preventDefault()
                  onOpen(internal)
                }}
              >
                {label}
              </a>
            ) : (
              <a {...props} href={href} target="_blank" rel="noreferrer">
                {label}
              </a>
            )
          },
        }}
      >
        {prepareMarkdownReferences(children)}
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

function FileTree({
  nodes,
  selected,
  expanded,
  onToggle,
  onSelect,
}: {
  nodes: FileTreeNode[]
  selected: string
  expanded: Set<string>
  onToggle: (path: string) => void
  onSelect: (path: string) => void
}) {
  return (
    <ul className="skill-file-tree">
      {nodes.map(node => (
        <li key={node.path}>
          {node.type === "directory" ? (
            <>
              <button className="directory" onClick={() => onToggle(node.path)} type="button">
                <span>{expanded.has(node.path) ? "▾" : "▸"}</span> {node.name}
              </button>
              {expanded.has(node.path) && node.children && (
                <FileTree
                  nodes={node.children}
                  selected={selected}
                  expanded={expanded}
                  onToggle={onToggle}
                  onSelect={onSelect}
                />
              )}
            </>
          ) : (
            <button
              className={`file ${selected === node.path ? "selected" : ""}`}
              title={node.path}
              onClick={() => onSelect(node.path)}
              type="button"
            >
              <span>◇</span> {node.name}
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

export function KnowledgeSkillExplorer({ initialSkills }: { initialSkills: Skill[] }) {
  const [selected, setSelected] = useState(initialSkills[0]?.id ?? "")
  const [version, setVersion] = useState(initialSkills[0]?.currentVersionId ?? "")
  const [compare, setCompare] = useState("")
  const [mode, setMode] = useState<"preview" | "source" | "diff">("preview")
  const [detail, setDetail] = useState<Detail | null>(null)
  const [documentPath, setDocumentPath] = useState("SKILL.md")
  const [expanded, setExpanded] = useState<Set<string>>(new Set(["references"]))
  const [error, setError] = useState("")
  const documentTop = useRef<HTMLDivElement>(null)
  const skill = useMemo(
    () => initialSkills.find(item => item.id === selected),
    [initialSkills, selected],
  )
  const files = detail?.version.files ?? {}
  const tree = useMemo(() => buildFileTree(files), [files])
  const content = files[documentPath] ?? ""

  useEffect(() => {
    if (!selected || !version) return
    const query = new URLSearchParams({ version })
    if (compare) query.set("compare", compare)
    setError("")
    fetch(`/api/domain-skills/${selected}?${query}`)
      .then(async response => {
        const next = await response.json()
        if (!response.ok) throw new Error(next.error ?? "加载 Skill 版本失败")
        return next as Detail
      })
      .then(next => {
        setDetail(next)
        const entry = defaultDocument(next.version.files)
        setDocumentPath(entry)
        setExpanded(openDirectoriesFor(entry))
      })
      .catch(cause => setError(cause instanceof Error ? cause.message : "加载 Skill 版本失败"))
  }, [selected, version, compare])

  function choose(id: string) {
    const next = initialSkills.find(item => item.id === id)
    setSelected(id)
    setVersion(next?.currentVersionId ?? "")
    setCompare("")
  }

  function openDocument(path: string) {
    if (files[path] === undefined) return
    setDocumentPath(path)
    setExpanded(current => new Set([...current, ...ancestorDirectories(path)]))
    setMode(current => (current === "diff" ? "preview" : current))
    requestAnimationFrame(() => documentTop.current?.scrollIntoView({ behavior: "smooth" }))
  }

  async function restore() {
    if (!detail || !confirm("恢复所选版本并创建一个新版本？")) return
    await fetch(`/api/domain-skills/${selected}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ versionId: version }),
    })
    location.reload()
  }

  const domains = [...new Set(initialSkills.map(item => item.domain))]
  return (
    <div className="skill-browser">
      <aside>
        {domains.map(domain => (
          <div key={domain}>
            <b>{domain}</b>
            {initialSkills
              .filter(item => item.domain === domain)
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
              <select value={version} onChange={event => setVersion(event.target.value)}>
                {skill.versions.map(item => (
                  <option value={item.id} key={item.id}>
                    {new Date(item.createdAt).toLocaleString()} · {item.changeSummary}
                  </option>
                ))}
              </select>
              <select value={compare} onChange={event => setCompare(event.target.value)}>
                <option value="">对比父版本</option>
                {skill.versions
                  .filter(item => item.id !== version)
                  .map(item => (
                    <option value={item.id} key={item.id}>
                      对比 {new Date(item.createdAt).toLocaleString()}
                    </option>
                  ))}
              </select>
              {(["preview", "source", "diff"] as const).map(item => (
                <button
                  className={mode === item ? "active" : "secondary"}
                  onClick={() => setMode(item)}
                  key={item}
                >
                  {item === "preview" ? "Markdown 预览" : item === "source" ? "源码" : "版本 Diff"}
                </button>
              ))}
            </div>
            {error && <p className="error">{error}</p>}
            {detail && (
              <div className="skill-package-browser">
                <nav className="skill-package-tree" aria-label="Skill 文件目录">
                  <div>
                    <strong>文件</strong>
                    <small>{Object.keys(files).length} 个文档</small>
                  </div>
                  <FileTree
                    nodes={tree}
                    selected={documentPath}
                    expanded={expanded}
                    onToggle={path =>
                      setExpanded(current => {
                        const next = new Set(current)
                        if (next.has(path)) next.delete(path)
                        else next.add(path)
                        return next
                      })
                    }
                    onSelect={openDocument}
                  />
                </nav>
                <div className="skill-document" ref={documentTop}>
                  <div className="skill-document-heading">
                    <span>当前文档</span>
                    <code>{documentPath}</code>
                  </div>
                  {mode === "preview" && (
                    <MarkdownDocument
                      currentPath={documentPath}
                      files={files}
                      onOpen={openDocument}
                    >
                      {content}
                    </MarkdownDocument>
                  )}
                  {mode === "source" && (
                    <CodeMirror
                      value={content}
                      extensions={[markdown()]}
                      editable={false}
                      readOnly
                      basicSetup={{
                        lineNumbers: true,
                        foldGutter: true,
                        highlightActiveLine: false,
                      }}
                      theme="dark"
                    />
                  )}
                  {mode === "diff" && <DiffView parts={detail.diff} />}
                </div>
              </div>
            )}
            <p className="muted">
              来源：<a href={detail?.version.sourceUrl}>{detail?.version.sourceUrl}</a>
            </p>
          </>
        ) : (
          <p className="muted">暂无域名知识 Skill，请先从扩展蒸馏网页。</p>
        )}
      </section>
    </div>
  )
}
