export function createCardEventHub() {
  const listeners = new Set<() => void>()
  let revision = 0
  return {
    get revision() {
      return revision
    },
    publish() {
      revision += 1
      listeners.forEach(listener => listener())
      return revision
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export type CardEventHub = ReturnType<typeof createCardEventHub>
