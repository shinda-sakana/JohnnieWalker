import { describe, expect, it, vi } from "vitest"
import { startCompletionRuntime } from "./runtime-lifecycle"

describe("completion runtime lifecycle", () => {
  it("starts editor observation before live-tree preparation finishes", async () => {
    let finishTreePreparation!: () => void
    const treePreparation = new Promise<void>(resolve => {
      finishTreePreparation = resolve
    })
    const controller = { start: vi.fn() }
    const liveTree = { start: vi.fn(() => treePreparation) }

    const running = startCompletionRuntime({ controller, liveTree })

    expect(controller.start).toHaveBeenCalledOnce()
    expect(liveTree.start).toHaveBeenCalledOnce()

    finishTreePreparation()
    await running
  })
})
