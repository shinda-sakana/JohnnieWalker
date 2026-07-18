export type SessionEventHub = ReturnType<typeof createSessionEventHub>

export function createSessionEventHub() {
  const listeners = new Map<string, Set<() => void>>()
  return {
    publish(sessionId: string) {
      for (const listener of listeners.get(sessionId) ?? []) {
        try {
          listener()
        } catch (error) {
          console.error("Distill session listener failed", error)
        }
      }
    },
    subscribe(sessionId: string, listener: () => void) {
      const sessionListeners = listeners.get(sessionId) ?? new Set<() => void>()
      sessionListeners.add(listener)
      listeners.set(sessionId, sessionListeners)
      return () => {
        sessionListeners.delete(listener)
        if (!sessionListeners.size) listeners.delete(sessionId)
      }
    },
  }
}
