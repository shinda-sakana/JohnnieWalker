import { describe, expect, it, vi } from "vitest"
const { get, updateEditedText, remove } = vi.hoisted(() => ({ get: vi.fn(), updateEditedText: vi.fn(), remove: vi.fn() }))
vi.mock("@/server/runtime", () => ({ runtime: () => ({ writingTasks: { get, updateEditedText, delete: remove } }) }))
import { DELETE, GET, PATCH } from "./route"

const context = { params: Promise.resolve({ id: "task-1" }) }
describe("writing task detail route", () => {
  it("gets, edits, and deletes one task", async () => {
    get.mockReturnValue({ id: "task-1" })
    updateEditedText.mockReturnValue({ id: "task-1", editedText: "改稿" })
    remove.mockReturnValue(true)
    expect((await GET(new Request("http://local"), context)).status).toBe(200)
    expect((await PATCH(new Request("http://local", { method: "PATCH", body: JSON.stringify({ editedText: "改稿" }) }), context)).status).toBe(200)
    expect((await DELETE(new Request("http://local", { method: "DELETE" }), context)).status).toBe(204)
  })
})
