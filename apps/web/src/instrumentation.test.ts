import { afterEach, describe, expect, it, vi } from "vitest"
import { register } from "./instrumentation"
import { resetRuntime, runSchedulerTick, runtime } from "./server/runtime"

describe("node instrumentation", () => {
  const previousRuntime = process.env.NEXT_RUNTIME
  const previousPath = process.env.DATABASE_PATH
  afterEach(async () => {
    await resetRuntime()
    vi.restoreAllMocks()
    if (previousRuntime === undefined) delete process.env.NEXT_RUNTIME
    else process.env.NEXT_RUNTIME = previousRuntime
    if (previousPath === undefined) delete process.env.DATABASE_PATH
    else process.env.DATABASE_PATH = previousPath
  })

  it("registers one runtime worker and one scheduler across repeated calls", async () => {
    process.env.NEXT_RUNTIME = "nodejs"
    process.env.DATABASE_PATH = ":memory:"
    const unref = vi.fn()
    const interval = vi
      .spyOn(globalThis, "setInterval")
      .mockReturnValue({ unref } as unknown as NodeJS.Timeout)
    await register()
    const first = runtime()
    await register()
    expect(runtime()).toBe(first)
    expect(interval).toHaveBeenCalledOnce()
    expect(unref).toHaveBeenCalledOnce()
  })

  it("skips a scheduler tick that overlaps a pending runtime reset", async () => {
    process.env.NEXT_RUNTIME = "nodejs"
    process.env.DATABASE_PATH = ":memory:"
    await register()
    const active = runtime()
    let release: () => void = () => undefined
    vi.spyOn(active.cardWorker, "stop").mockReturnValue(
      new Promise(resolve => {
        release = resolve
      }),
    )
    const shutdown = resetRuntime()
    await expect(runSchedulerTick()).resolves.toBeUndefined()
    release()
    await shutdown
  })
})
