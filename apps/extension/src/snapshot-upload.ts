import type { CaptureDocument } from "@browser-distill/document-reader"

type UploadOptions = {
  fetcher?: typeof fetch
  baseUrl?: string
  onProgress?: (progress: { uploaded: number; total: number }) => void
  distillRequirement?: string
  selectedPreferenceSkillIds?: string[]
}

async function json<T>(response: Response): Promise<T> {
  const value = await response.json().catch(() => ({}))
  if (!response.ok)
    throw new Error((value as any).error ?? `Snapshot upload failed (${response.status})`)
  return value as T
}

async function sha256(value: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", Uint8Array.from(value).buffer)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("")
}

export async function uploadSnapshot(capture: CaptureDocument, options: UploadOptions = {}) {
  const fetcher = options.fetcher ?? fetch
  const base = options.baseUrl ?? "http://127.0.0.1:3000/api"
  const requirement = options.distillRequirement?.trim()
  if (requirement && requirement.length > 2_000) throw new Error("蒸馏要求不能超过 2000 个字符")
  const document = {
    ...capture,
    metadata: {
      ...capture.metadata,
      ...(requirement ? { userDistillRequirement: requirement } : {}),
      selectedPreferenceSkillIds: options.selectedPreferenceSkillIds ?? [],
    },
  }
  const bytes = new TextEncoder().encode(JSON.stringify(document))
  const created = await json<{ snapshotId: string; chunkSize: number }>(
    await fetcher(`${base}/document-snapshots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: capture.title, url: capture.url, expectedSize: bytes.length }),
    }),
  )
  const chunks = Math.ceil(bytes.length / created.chunkSize)
  for (let index = 0; index < chunks; index++) {
    const body = bytes.slice(index * created.chunkSize, (index + 1) * created.chunkSize)
    let response: Response | undefined
    for (let attempt = 0; attempt < 3; attempt++) {
      response = await fetcher(`${base}/document-snapshots/${created.snapshotId}/chunks/${index}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body,
      })
      if (response.ok) break
    }
    await json(response!)
    options.onProgress?.({ uploaded: index + 1, total: chunks })
  }
  return json<{ snapshotId: string; sessionId: string }>(
    await fetcher(`${base}/document-snapshots/${created.snapshotId}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chunks, hash: await sha256(bytes) }),
    }),
  )
}
