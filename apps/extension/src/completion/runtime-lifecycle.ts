type Startable = { start(): unknown | Promise<unknown> }

export function startCompletionRuntime({
  controller,
  liveTree,
  onLiveTreeError = () => undefined,
}: {
  controller: Startable
  liveTree: Startable
  onLiveTreeError?: (error: unknown) => void
}): Promise<void> {
  controller.start()
  return Promise.resolve(liveTree.start()).then(() => undefined, onLiveTreeError)
}
