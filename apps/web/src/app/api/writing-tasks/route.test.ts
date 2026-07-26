import { afterEach, describe, expect, it, vi } from "vitest"

const { create, list, runtime } = vi.hoisted(() => ({ create: vi.fn(), list: vi.fn(), runtime: vi.fn() }))
vi.mock("@/server/runtime", () => ({ runtime }))
import { GET, POST } from "./route"

const node = { id: "n", childIds: [], domPath: [0], tag: "p", attributes: {}, directText: "x", stats: { childCount: 0, textChars: 1 } }
const input = {
  pageUrl: "https://example.com/doc", pageTitle: "Doc", originatingTabId: 1, requirement: "写文章",
  anchor: { anchorId: "a", hashId: "h", offset: 0, documentToken: "d", capturedAt: 1 },
  documentContext: {
    treeId: "t", treeVersion: 1, activeNodeId: "n",
    initialDisclosure: { treeId: "t", version: 1, nodes: [{ ...node, depth: 0 }] },
    caretDisclosure: { treeId: "t", version: 1, activeNodeId: "n", ancestors: [], active: node, precedingSiblings: [], followingSiblings: [], children: [], caret: { before: "", after: "x" } },
    semanticSignature: { regionKey: "r", digest: "d", tokens: ["x"] }, recentEdits: [],
  },
}

describe("writing task collection route", () => {
  afterEach(() => vi.clearAllMocks())

  it("accepts a task and queries URL-scoped history", async () => {
    create.mockReturnValue({ id: "task-1", ...input, status: "preparing" })
    list.mockReturnValue([{ id: "task-1", requirement: "写文章" }])
    runtime.mockReturnValue({ writingTasks: { create, list } })

    const created = await POST(new Request("http://local/api/writing-tasks", { method: "POST", body: JSON.stringify(input) }))
    const listed = await GET(new Request("http://local/api/writing-tasks?url=https%3A%2F%2Fexample.com%2Fdoc&status=completed"))

    expect(created.status).toBe(202)
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ url: "https://example.com/doc", status: "completed" }))
    expect(await listed.json()).toEqual({ tasks: [{ id: "task-1", requirement: "写文章" }] })
  })

  it("returns 409 when a tab already has three active tasks", async () => {
    create.mockImplementation(() => { throw new Error("A browser tab may have at most three active writing tasks") })
    runtime.mockReturnValue({ writingTasks: { create, list } })
    const response = await POST(new Request("http://local/api/writing-tasks", { method: "POST", body: JSON.stringify(input) }))
    expect(response.status).toBe(409)
  })
})
