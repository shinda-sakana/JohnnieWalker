import { describe, expect, it, vi } from "vitest"
import type { PreparedCompletionContext } from "@browser-distill/shared"
import { createCompletionStreamService } from "./completion-stream-service"

const documentContext = {
  treeId: "tree", treeVersion: 2, activeNodeId: "active",
  initialDisclosure: { treeId: "tree", version: 2, nodes: [] },
  caretDisclosure: {
    treeId: "tree", version: 2, activeNodeId: "active", ancestors: [],
    active: { id: "active", childIds: [], domPath: [], tag: "p", attributes: {}, directText: "hello", stats: { childCount: 0, textChars: 5 } },
    precedingSiblings: [], followingSiblings: [], children: [], caret: { before: "hel", after: "lo" },
  },
  semanticSignature: { regionKey: "active", digest: "d", tokens: ["hello"] }, recentEdits: [],
}
const input = {
  pageUrl: "https://example.com/doc", pageTitle: "Doc", before: "hel", after: "lo", blocks: [],
  committedText: "", anchorFingerprint: "anchor", revision: 1,
  sessionId: "session", requestFamilyId: "family", diagnosticRequestId: "trace", pageContextVersion: 2, trieRevision: 0,
  documentContext,
}
const prepared: PreparedCompletionContext = { document: documentContext, terms: [], knowledgeSkills: [] }

describe("prepared completion stream", () => {
  it("strictly gates candidate generation on context preparation", async () => {
    let resolve!: (value: PreparedCompletionContext) => void
    const pending = new Promise<PreparedCompletionContext>(next => { resolve = next })
    const context = { prepare: vi.fn(() => pending) }
    const model = { streamCandidate: vi.fn(async function* () { yield "seed text" }) }
    const service = createCompletionStreamService({ model, context })
    const events: any[] = []
    const reading = (async () => { for await (const event of service.open(input)) events.push(event) })()

    await vi.waitFor(() => expect(events.map(item => item.event)).toEqual([
      { type: "preparation-status", stage: "document-structure" },
      { type: "preparation-status", stage: "knowledge-match" },
    ]))
    expect(model.streamCandidate).not.toHaveBeenCalled()
    resolve(prepared)
    await reading
    expect(model.streamCandidate).toHaveBeenCalled()
    expect(events).toContainEqual(expect.objectContaining({ event: { type: "preparation-status", stage: "completion-generation" } }))
  })

  it("emits preparation error and starts no candidates when preparation fails", async () => {
    const model = { streamCandidate: vi.fn() }
    const service = createCompletionStreamService({
      model,
      context: { prepare: vi.fn(async () => { throw new Error("term failure") }) },
    })
    const events = []
    for await (const event of service.open(input)) events.push(event)
    expect(events.at(-1)?.event).toEqual({ type: "preparation-error", stage: "knowledge-match", message: "term failure", retryable: true })
    expect(model.streamCandidate).not.toHaveBeenCalled()
  })

  it("finishes seed before starting exactly two concurrently consumed branches", async () => {
    const calls: string[] = []
    const model = {
      streamCandidate: vi.fn((prompt: string) => (async function* () {
        if (prompt.includes("Candidate: seed")) { calls.push("seed"); yield "common seed"; return }
        if (prompt.includes("Candidate: branch-1")) { calls.push("branch-1"); yield "common one"; return }
        calls.push("branch-2"); yield "common two"
      })()),
    }
    const diagnostic = vi.fn()
    const service = createCompletionStreamService({ model, context: { prepare: async () => prepared }, diagnostic })
    const events: any[] = []
    for await (const event of service.open(input)) events.push(event)

    expect(calls).toEqual(["seed", "branch-1", "branch-2"])
    const seedTerminal = events.findIndex(item => item.event.type === "terminal" && item.event.candidateId === "seed")
    const firstBranch = events.findIndex(item => item.event.type === "fork")
    expect(seedTerminal).toBeLessThan(firstBranch)
    expect(events.filter(item => item.event.type === "terminal").map(item => item.event.candidateId)).toEqual(["seed", "branch-1", "branch-2"])
    expect(events.at(-1)?.event).toEqual({ type: "phase-complete", terminalCount: 3 })
    const names = diagnostic.mock.calls.map(([, name]) => name)
    expect(names).toEqual(expect.arrayContaining(["stream-received", "document-validated", "generation-start", "generation-first-append", "candidate-terminal", "phase-complete", "stream-complete"]))
    expect(diagnostic.mock.calls.every(([scope]) => scope.diagnosticRequestId === "trace")).toBe(true)
    expect(JSON.stringify(diagnostic.mock.calls)).not.toContain("common seed")
  })

  it("isolates one failed branch without retrying it", async () => {
    const model = {
      streamCandidate: vi.fn((prompt: string) => (async function* () {
        if (prompt.includes("Candidate: seed")) { yield "seed"; return }
        if (prompt.includes("Candidate: branch-1")) throw new Error("branch failed")
        yield "branch two"
      })()),
    }
    const service = createCompletionStreamService({ model, context: { prepare: async () => prepared } })
    const events: any[] = []
    for await (const event of service.open(input)) events.push(event)
    expect(events).toContainEqual(expect.objectContaining({ event: { type: "candidate-error", candidateId: "branch-1", message: "branch failed" } }))
    expect(events).toContainEqual(expect.objectContaining({ event: expect.objectContaining({ type: "terminal", candidateId: "branch-2" }) }))
    expect(model.streamCandidate).toHaveBeenCalledTimes(3)
  })

  it("records an aborted request under the same diagnostic identity", async () => {
    const diagnostic = vi.fn()
    const abort = new AbortController()
    abort.abort()
    const service = createCompletionStreamService({ model: { streamCandidate: vi.fn() }, context: { prepare: async () => prepared }, diagnostic })
    for await (const _event of service.open(input, abort.signal)) {}
    expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({ diagnosticRequestId: "trace" }), "stream-aborted", expect.anything())
  })
})
