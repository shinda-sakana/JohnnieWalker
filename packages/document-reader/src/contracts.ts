import { z } from "zod"

export const boundarySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("shadow"),
    mode: z.enum(["open", "closed-captured", "closed-unavailable"]),
  }),
  z.object({
    kind: z.literal("frame"),
    status: z.enum(["captured", "cross-origin-unavailable", "capture-error"]),
    source: z.string().url().optional(),
  }),
])
export type Boundary = z.infer<typeof boundarySchema>

export type CaptureNode = {
  tag: string
  role?: string
  text?: string
  attributes?: Record<string, string>
  boundary?: Boundary
  children?: CaptureNode[]
}

export const captureNodeSchema: z.ZodType<CaptureNode> = z.lazy(() =>
  z.object({
    tag: z.string().min(1),
    role: z.string().optional(),
    text: z.string().optional(),
    attributes: z.record(z.string()).optional(),
    boundary: boundarySchema.optional(),
    children: z.array(captureNodeSchema).optional(),
  }),
)

export const captureDocumentSchema = z.object({
  title: z.string().min(1).max(500),
  url: z.string().url(),
  description: z.string().max(2_000).optional(),
  metadata: z.record(z.unknown()).default({}),
  root: captureNodeSchema,
})
export type CaptureDocument = z.infer<typeof captureDocumentSchema>

export const pageKindSchema = z.enum([
  "blog",
  "news",
  "technical-docs",
  "api-docs",
  "paper",
  "encyclopedia",
  "forum",
  "qa",
  "social",
  "video",
  "audio",
  "gallery",
  "product",
  "listing",
  "reviews",
  "repository",
  "issue",
  "pull-request",
  "ide",
  "dashboard",
  "search",
  "job",
  "real-estate",
  "travel",
  "course",
  "saas",
  "admin",
  "generic",
])
export type PageKind = z.infer<typeof pageKindSchema>

export const pageClassificationSchema = z.object({
  kind: pageKindSchema,
  family: z.enum([
    "article",
    "community",
    "media",
    "commerce",
    "developer",
    "information",
    "application",
    "generic",
  ]),
  confidence: z.number().min(0).max(1),
  signals: z.array(z.object({ name: z.string(), weight: z.number(), evidence: z.string() })),
})
export type PageClassification = z.infer<typeof pageClassificationSchema>

export type SnapshotNode = {
  id: string
  tag: string
  role?: string
  label?: string
  text?: string
  attributes: Record<string, string>
  boundary?: Boundary
  children: SnapshotNode[]
  stats: { childCount: number; textChars: number }
}

export const snapshotNodeSchema: z.ZodType<SnapshotNode> = z.lazy(() =>
  z.object({
    id: z.string().min(1),
    tag: z.string().min(1),
    role: z.string().optional(),
    label: z.string().optional(),
    text: z.string().optional(),
    attributes: z.record(z.string()),
    boundary: boundarySchema.optional(),
    children: z.array(snapshotNodeSchema),
    stats: z.object({ childCount: z.number().int().nonnegative(), textChars: z.number().int() }),
  }),
)

export const snapshotTreeSchema = z.object({
  version: z.literal(1),
  title: z.string(),
  url: z.string().url(),
  description: z.string().optional(),
  metadata: z.record(z.unknown()),
  classification: pageClassificationSchema.optional(),
  root: snapshotNodeSchema,
  stats: z.object({ nodeCount: z.number().int().positive(), textChars: z.number().int() }),
})
export type SnapshotTree = z.infer<typeof snapshotTreeSchema>

export type SemanticRegion = {
  id: string
  role: string
  label: string
  nodeIds: string[]
  childCount: number
  textChars: number
}

export type SemanticDocument = {
  classification: PageClassification
  regions: SemanticRegion[]
}

export type DistillationContext = {
  title: string
  url: string
  classification: PageClassification
  evidence: Array<{ nodeId: string; role?: string; content: string }>
  inaccessible: Array<{ nodeId: string; reason: string }>
}

export type LiveTreeNode = {
  id: string
  parentId?: string
  domChildIndex?: number
  childIds: string[]
  domPath: number[]
  tag: string
  role?: string
  attributes: Record<string, string>
  boundary?: Boundary
  directText: string
  aggregateText: string
  stats: { childCount: number; textChars: number }
}

export type LiveTreeState = {
  treeId: string
  version: number
  title: string
  url: string
  rootId: string
  nodes: Record<string, LiveTreeNode>
}

export type LiveTreePatch =
  | { type: "insertNode"; parentId: string; index: number; node: CaptureNode }
  | { type: "removeNode"; nodeId: string }
  | { type: "moveNode"; nodeId: string; parentId: string; index: number }
  | { type: "updateText"; nodeId: string; directText: string }
  | { type: "updateAttributes"; nodeId: string; attributes: Record<string, string> }

export type CaretLocator = { treeId: string; nodeId: string; offset: number }
