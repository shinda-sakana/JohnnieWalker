import { describe, expect, it } from "vitest"
import { createDatabase } from "@browser-distill/db"
import { createWritingTaskService } from "./writing-task-service"

const node = {
  id: "node", childIds: [], domPath: [0], tag: "p", attributes: {}, directText: "上下文",
  stats: { childCount: 0, textChars: 3 },
}
const input = {
  pageUrl: "https://example.com/doc",
  pageTitle: "Doc",
  originatingTabId: 9,
  requirement: "写一篇分析",
  anchor: { anchorId: "a", hashId: "h", offset: 1, documentToken: "d", capturedAt: 1 },
  documentContext: {
    treeId: "tree", treeVersion: 1, activeNodeId: "node",
    initialDisclosure: { treeId: "tree", version: 1, nodes: [{ ...node, depth: 0 }] },
    caretDisclosure: {
      treeId: "tree", version: 1, activeNodeId: "node", ancestors: [], active: node,
      precedingSiblings: [], followingSiblings: [], children: [], caret: { before: "上", after: "下文" },
    },
    semanticSignature: { regionKey: "r", digest: "d", tokens: ["上下文"] }, recentEdits: [],
  },
}

describe("writing task service", () => {
  it("persists research and draft events before completing a background task", async () => {
    const db = createDatabase(":memory:")
    const scheduled: Array<() => Promise<void>> = []
    const service = createWritingTaskService({
      db,
      model: {
        async research({ onCall }: any) {
          const call = { type: "finish" as const, reason: "资料充分" }
          onCall?.(call)
          return { research: { calls: [call], sources: [] }, loadedSkills: [], finished: true, sources: [] }
        },
        async *generate() { yield "第一段"; yield "\n第二段" },
      },
      schedule: run => scheduled.push(run),
    })

    const task = service.create(input)
    expect(task.status).toBe("preparing")
    await scheduled[0]()

    expect(db.getWritingTask(task.id)).toMatchObject({
      status: "completed",
      draft: "第一段\n第二段",
      editedText: "第一段\n第二段",
      insertable: true,
    })
    expect(db.listWritingTaskEvents(task.id).map(item => item.event.type)).toEqual([
      "status", "research-call", "status", "draft-append", "draft-append", "completed",
    ])
    db.close()
  })

  it("allows at most three active tasks for one browser tab", () => {
    const db = createDatabase(":memory:")
    const service = createWritingTaskService({
      db,
      model: { async research() { throw new Error("unused") }, async *generate() {} },
      schedule: () => {},
    })

    service.create(input)
    service.create(input)
    service.create(input)
    expect(() => service.create(input)).toThrow(/three active/i)
    expect(db.countActiveWritingTasksForTab(9)).toBe(3)
    db.close()
  })

  it("replays persisted events before delivering live events", () => {
    const db = createDatabase(":memory:")
    const service = createWritingTaskService({
      db,
      model: { async research() { throw new Error("unused") }, async *generate() {} },
      schedule: () => {},
    })
    const task = service.create(input)
    service.events.publish(task.id, { type: "status", status: "researching" })
    const received: number[] = []
    const unsubscribe = service.events.subscribe(task.id, 0, event => received.push(event.sequence))
    service.events.publish(task.id, { type: "status", status: "generating" })
    unsubscribe()

    expect(received).toEqual([1, 2])
    db.close()
  })

  it("retries a terminal task as a fresh persisted attempt", async () => {
    const db = createDatabase(":memory:")
    const scheduled: Array<() => Promise<void>> = []
    const service = createWritingTaskService({
      db,
      model: {
        async research() { throw new Error("first attempt failed") },
        async *generate() {},
      },
      schedule: run => scheduled.push(run),
    })
    const task = service.create(input)
    await scheduled.shift()!()
    expect(db.getWritingTask(task.id)?.status).toBe("failed")

    const retried = service.retry(task.id)

    expect(retried).toMatchObject({ status: "preparing", draft: "", error: undefined })
    expect(scheduled).toHaveLength(1)
    db.close()
  })
})
