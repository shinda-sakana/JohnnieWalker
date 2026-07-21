import { mkdir, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join, posix, resolve } from "node:path"
import { randomUUID } from "node:crypto"
import { diffLines } from "diff"
import { getDomain } from "tldts"
import type { SkillFiles } from "@browser-distill/db"

const refPattern = /```distill:ref\s*\n([^\n`]+)\s*\n```/g
const linkedRefPattern = /^[ \t]*(?:>[ \t]*)?\[distill:ref\]\(([^)\n]+)\)[ \t]*$/gm
const quotedRefPattern = /^[ \t]*>[ \t]*distill:ref[ \t]+(\S+\.md)[ \t]*$/gm
const linkedFileKeyPattern = /^\[[^\]\n]+\]\(([^)\n]+)\)$/

function normalizeReferenceTarget(raw: string) {
  const target = raw.trim()
  const linkedPath = target.match(linkedFileKeyPattern)?.[1]?.trim()
  return safePath(linkedPath ?? target)
}

function normalizeSkillFileKeys(files: SkillFiles): SkillFiles {
  const normalized: SkillFiles = {}
  for (const [rawPath, content] of Object.entries(files)) {
    const linkedPath = rawPath.trim().match(linkedFileKeyPattern)?.[1]?.trim()
    const path = linkedPath ? safePath(linkedPath) : rawPath
    if (normalized[path] !== undefined && normalized[path] !== content)
      throw new Error(`Duplicate Skill file path after normalization: ${path}`)
    normalized[path] = content
  }
  return normalized
}

export function normalizeDistillReferences(files: SkillFiles): SkillFiles {
  return Object.fromEntries(
    Object.entries(normalizeSkillFileKeys(files)).map(([path, content]) => [
      path,
      content
        .replace(linkedRefPattern, (_, raw) => `\`\`\`distill:ref\n${String(raw).trim()}\n\`\`\``)
        .replace(quotedRefPattern, (_, raw) => `\`\`\`distill:ref\n${String(raw).trim()}\n\`\`\``)
        .replace(
          refPattern,
          (_, raw) => `\`\`\`distill:ref\n${normalizeReferenceTarget(String(raw))}\n\`\`\``,
        ),
    ]),
  )
}
export function normalizeDomain(value: string) {
  const host = new URL(value).hostname.toLowerCase()
  return getDomain(host, { allowPrivateDomains: true }) ?? host
}
function safePath(path: string) {
  const normalized = posix.normalize(path.replaceAll("\\", "/"))
  if (
    !normalized ||
    normalized.startsWith("/") ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.includes(":") ||
    !normalized.endsWith(".md")
  )
    throw new Error(`Skill path must be a safe relative Markdown path: ${path}`)
  return normalized
}
export function validateSkillFiles(files: SkillFiles) {
  const normalizedFiles = normalizeDistillReferences(files)
  if (!normalizedFiles["SKILL.md"]) throw new Error("SKILL.md is required")
  for (const [path, content] of Object.entries(normalizedFiles)) {
    safePath(path)
    if (typeof content !== "string" || !content.trim())
      throw new Error(`Skill file is empty: ${path}`)
    for (const match of content.matchAll(refPattern)) {
      const ref = safePath(match[1].trim())
      if (!normalizedFiles[ref]) throw new Error(`Referenced file not found: ${ref}`)
    }
  }
  return normalizedFiles
}
export function expandReferences(
  files: SkillFiles,
  entry = "SKILL.md",
  stack: string[] = [],
): string {
  const normalizedFiles = validateSkillFiles(files)
  const path = safePath(entry)
  if (stack.includes(path))
    throw new Error(`Reference cycle detected: ${[...stack, path].join(" -> ")}`)
  if (stack.length >= 8) throw new Error("Reference depth exceeds 8")
  return normalizedFiles[path].replace(refPattern, (_, raw) => {
    const ref = safePath(String(raw).trim())
    return `\n\n> Reference: \`${ref}\`\n\n${expandReferences(normalizedFiles, ref, [...stack, path])}\n\n> End reference: \`${ref}\`\n`
  })
}
export function createLineDiff(before: string, after: string) {
  return diffLines(before, after).map(part => ({
    value: part.value,
    type: part.added
      ? ("added" as const)
      : part.removed
        ? ("removed" as const)
        : ("unchanged" as const),
  }))
}
export async function materializeSkill(
  root: string,
  domain: string,
  slug: string,
  files: SkillFiles,
) {
  const normalizedFiles = validateSkillFiles(files)
  const target = resolve(root, domain, slug),
    temporary = `${target}.tmp-${randomUUID()}`,
    backup = `${target}.old-${randomUUID()}`
  await mkdir(temporary, { recursive: true })
  for (const [path, content] of Object.entries(normalizedFiles)) {
    const output = join(temporary, ...safePath(path).split("/"))
    await mkdir(dirname(output), { recursive: true })
    await writeFile(output, content, "utf8")
  }
  try {
    await rename(target, backup)
  } catch (error: any) {
    if (error?.code !== "ENOENT") throw error
  }
  await rename(temporary, target)
  await rm(backup, { recursive: true, force: true })
  return target
}
