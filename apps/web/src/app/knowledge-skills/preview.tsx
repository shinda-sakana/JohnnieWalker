"use client"

import CodeMirror from "@uiw/react-codemirror"
import { markdown } from "@codemirror/lang-markdown"
import { useEffect, useMemo, useRef, useState } from "react"
import { Icon } from "../semantic-icon"
import ReactMarkdown, { defaultUrlTransform } from "react-markdown"
import remarkGfm from "remark-gfm"
import {
  ancestorDirectories,
  buildFileTree,
  decodeDistillReference,
  defaultDocument,
  prepareMarkdownReferences,
  resolveSkillDocumentLink,
  filterSkillsByDomain,
  selectSkillForDomain,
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
type MenuOption = { value: string; label: string; description?: string }

function SelectMenu({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: MenuOption[]
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const selected = options.find(option => option.value === value) ?? options[0]
  return (
    <div
      className={`select-menu ${open ? "open" : ""}`}
      ref={menu}
      onBlur={event => {
        if (!menu.current?.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={event => {
        if (event.key === "Escape") setOpen(false)
      }}
    >
      <span className="select-label">{label}</span>
      <button
        className="select-trigger"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(current => !current)}
      >
        <span>
          <strong>{selected?.label ?? "请选择"}</strong>
          {selected?.description && <small>{selected.description}</small>}
        </span>
        <i aria-hidden="true" />
      </button>
      {open && (
        <div className="select-popover" role="listbox" aria-label={label}>
          {options.map(option => (
            <button
              className={option.value === value ? "selected" : ""}
              role="option"
              aria-selected={option.value === value}
              type="button"
              key={option.value}
              onClick={() => {
                onChange(option.value)
                setOpen(false)
              }}
            >
              <span>
                <strong>{option.label}</strong>
                {option.description && <small>{option.description}</small>}
              </span>
              {option.value === value && <span className="selection-mark">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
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
                  <small>{exists ? "打开文档" : "目标不存在"}</small>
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
                <span className="tree-chevron">{expanded.has(node.path) ? "⌄" : "›"}</span>
                <span>{node.name}</span>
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
              <span className="file-mark" aria-hidden="true" />
              <span>{node.name}</span>
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

export function KnowledgeSkillExplorer({ initialSkills }: { initialSkills: Skill[] }) {
  const [domainFilter, setDomainFilter] = useState("all")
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
  const visibleSkills = useMemo(
    () => filterSkillsByDomain(initialSkills, domainFilter),
    [initialSkills, domainFilter],
  )

  useEffect(() => {
    const query = new URLSearchParams(location.search)
    const requestedDomain = query.get("domain") ?? "all"
    const requestedSkill = query.get("skill") ?? selected
    setDomainFilter(
      requestedDomain === "all" || initialSkills.some(item => item.domain === requestedDomain)
        ? requestedDomain
        : "all",
    )
    const next = selectSkillForDomain(initialSkills, requestedDomain, requestedSkill)
    if (next) choose(next)
  }, [])

  useEffect(() => {
    if (!selected) return
    const query = new URLSearchParams(location.search)
    domainFilter === "all" ? query.delete("domain") : query.set("domain", domainFilter)
    query.set("skill", selected)
    history.replaceState(null, "", `${location.pathname}?${query}`)
  }, [domainFilter, selected])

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
  function chooseDomain(domain: string) {
    const next = selectSkillForDomain(initialSkills, domain, selected)
    setDomainFilter(domain)
    if (next !== selected) choose(next)
  }
  function openDocument(path: string) {
    if (files[path] === undefined) return
    setDocumentPath(path)
    setExpanded(current => new Set([...current, ...ancestorDirectories(path)]))
    setMode(current => (current === "diff" ? "preview" : current))
    requestAnimationFrame(() =>
      documentTop.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    )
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
  const versionOptions =
    skill?.versions.map((item, index) => ({
      value: item.id,
      label: index === 0 ? "当前版本" : `历史版本 ${skill.versions.length - index}`,
      description: `${new Date(item.createdAt).toLocaleString()} · ${item.changeSummary}`,
    })) ?? []
  const compareOptions = [
    { value: "", label: "不对比", description: "查看单个版本" },
    ...(skill?.versions
      .filter(item => item.id !== version)
      .map(item => ({
        value: item.id,
        label: new Date(item.createdAt).toLocaleString(),
        description: item.changeSummary,
      })) ?? []),
  ]

  if (!initialSkills.length)
    return (
      <div className="empty-state">
        <strong>还没有域名知识 Skill</strong>
        <p>先从浏览器扩展蒸馏一个网页。</p>
      </div>
    )

  return (
    <div className="skill-workspace">
      <aside className="skill-catalog">
        <div className="pane-heading">
          <span>Skills</span>
          <small>{visibleSkills.length}</small>
        </div>
        {domains.length > 1 && (
          <div className="session-filter-group domain-filter">
            <span>域名</span>
            <div>
              <button
                className={domainFilter === "all" ? "active" : ""}
                onClick={() => chooseDomain("all")}
              >
                全部
              </button>
              {domains.map(domain => (
                <button
                  className={domainFilter === domain ? "active" : ""}
                  onClick={() => chooseDomain(domain)}
                  key={domain}
                >
                  {domain}
                </button>
              ))}
            </div>
          </div>
        )}
        {[...new Set(visibleSkills.map(item => item.domain))].map(domain => (
          <section key={domain}>
            <h2>{domain}</h2>
            {visibleSkills
              .filter(item => item.domain === domain)
              .map(item => (
                <button
                  className={selected === item.id ? "selected" : ""}
                  onClick={() => choose(item.id)}
                  key={item.id}
                >
                  <strong>{item.name}</strong>
                  <small>{item.summary}</small>
                </button>
              ))}
          </section>
        ))}
      </aside>

      <section className="skill-main">
        {skill && (
          <>
            <header className="skill-header">
              <div>
                <span className="skill-path">
                  {skill.domain} / {skill.slug}
                </span>
                <h2>{skill.name}</h2>
                <p>{skill.summary}</p>
              </div>
              <button className="restore-button" onClick={restore}>
                <span className="icon-label">
                  <Icon name="restore" />
                  恢复此版本
                </span>
              </button>
            </header>
            <div className="skill-controls">
              <div className="version-controls">
                <SelectMenu
                  label="查看版本"
                  value={version}
                  options={versionOptions}
                  onChange={setVersion}
                />
                <SelectMenu
                  label="对比版本"
                  value={compare}
                  options={compareOptions}
                  onChange={setCompare}
                />
              </div>
              <div className="view-switch" aria-label="文档查看模式">
                {(["preview", "source", "diff"] as const).map(item => (
                  <button
                    className={mode === item ? "active" : ""}
                    onClick={() => setMode(item)}
                    key={item}
                  >
                    {item === "preview" ? "预览" : item === "source" ? "源码" : "Diff"}
                  </button>
                ))}
              </div>
            </div>
            {error && <p className="error">{error}</p>}
            {detail && (
              <div className="package-workspace">
                <nav className="file-pane" aria-label="Skill 文件目录">
                  <div className="pane-heading">
                    <span>文件</span>
                    <small>{Object.keys(files).length}</small>
                  </div>
                  <FileTree
                    nodes={tree}
                    selected={documentPath}
                    expanded={expanded}
                    onToggle={path =>
                      setExpanded(current => {
                        const next = new Set(current)
                        next.has(path) ? next.delete(path) : next.add(path)
                        return next
                      })
                    }
                    onSelect={openDocument}
                  />
                </nav>
                <div className="document-pane" ref={documentTop}>
                  <header>
                    <span>当前文档</span>
                    <code>{documentPath}</code>
                  </header>
                  <div className="document-scroll">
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
              </div>
            )}
            {detail?.version.sourceUrl && (
              <footer className="skill-source">
                <span>来源</span>
                <a href={detail.version.sourceUrl} target="_blank" rel="noreferrer">
                  {detail.version.sourceUrl}
                </a>
              </footer>
            )}
          </>
        )}
      </section>
    </div>
  )
}
