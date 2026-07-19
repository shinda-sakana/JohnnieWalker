import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetRuntime, runtime } from "./runtime"

describe("server runtime lifecycle", () => {
  const previousPath = process.env.DATABASE_PATH
  beforeEach(() => {
    process.env.DATABASE_PATH = ":memory:"
  })
  afterEach(async () => {
    await resetRuntime()
    if (previousPath === undefined) delete process.env.DATABASE_PATH
    else process.env.DATABASE_PATH = previousPath
  })

  it("stops the singleton worker before closing its database", async () => {
    const active = runtime()
    let release: () => void = () => undefined
    const stopped = new Promise<void>(resolve => {
      release = resolve
    })
    vi.spyOn(active.cardWorker, "stop").mockReturnValue(stopped)
    const close = vi.spyOn(active.db, "close")

    const shutdown = resetRuntime()
    expect(close).not.toHaveBeenCalled()
    release()
    await shutdown
    expect(close).toHaveBeenCalledOnce()
  })

  it("creates only one worker per active runtime", () => {
    expect(runtime()).toBe(runtime())
  })
})
