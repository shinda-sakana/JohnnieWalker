export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { runtime, startScheduler } = await import("./server/runtime")
    runtime()
    startScheduler()
  }
}
