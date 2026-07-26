export type MergedStreamEvent =
  | { streamId: string; type: "chunk"; value: string }
  | { streamId: string; type: "error"; value: string }
  | { streamId: string; type: "done" }

type Outcome = {
  streamId: string
  result?: IteratorResult<string>
  error?: unknown
}

export async function* mergeAsyncStreams(
  sources: Array<{ id: string; stream: AsyncIterable<string> }>,
  signal?: AbortSignal,
): AsyncGenerator<MergedStreamEvent> {
  const iterators = new Map(sources.map(source => [source.id, source.stream[Symbol.asyncIterator]()]))
  const pending = new Map<string, Promise<Outcome>>()
  const schedule = (streamId: string) => {
    const iterator = iterators.get(streamId)!
    pending.set(streamId, iterator.next().then(
      result => ({ streamId, result }),
      error => ({ streamId, error }),
    ))
  }
  sources.forEach(source => schedule(source.id))
  let abortListener: (() => void) | undefined
  const aborted = signal ? new Promise<Outcome>(resolve => {
    abortListener = () => resolve({ streamId: "", error: new DOMException("Aborted", "AbortError") })
    signal.addEventListener("abort", abortListener, { once: true })
    if (signal.aborted) abortListener()
  }) : undefined
  try {
    while (pending.size) {
      const outcome = await Promise.race([
        ...pending.values(),
        ...(aborted ? [aborted] : []),
      ])
      if (!outcome.streamId) break
      pending.delete(outcome.streamId)
      if (outcome.error) {
        iterators.delete(outcome.streamId)
        yield { streamId: outcome.streamId, type: "error", value: outcome.error instanceof Error ? outcome.error.message : String(outcome.error) }
      } else if (outcome.result?.done) {
        iterators.delete(outcome.streamId)
        yield { streamId: outcome.streamId, type: "done" }
      } else {
        yield { streamId: outcome.streamId, type: "chunk", value: outcome.result!.value }
        schedule(outcome.streamId)
      }
    }
  } finally {
    if (signal && abortListener) signal.removeEventListener("abort", abortListener)
    await Promise.allSettled([...iterators.values()].map(iterator => iterator.return?.()))
  }
}
