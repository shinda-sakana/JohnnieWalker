import type { CaptureDocument, CaretLocator, LiveTreePatch } from "@browser-distill/document-reader"
import type { TabTreeRegistry } from "./tab-tree-host"

export type LiveTreeMessage =
  | { type: "live-tree-initialize"; navigationKey: string; capture: CaptureDocument }
  | { type: "live-tree-replace"; navigationKey: string; capture: CaptureDocument }
  | { type: "live-tree-patch"; navigationKey: string; patches: LiveTreePatch[] }
  | { type: "live-tree-caret-context"; locator: CaretLocator }
  | { type: "live-tree-initial-context" }
  | { type: "live-tree-export" }
  | { type: "live-tree-release" }

export const isLiveTreeMessage = (message: unknown): message is LiveTreeMessage =>
  Boolean(message && typeof message === "object" &&
    typeof (message as { type?: unknown }).type === "string" &&
    (message as { type: string }).type.startsWith("live-tree-"))

export function createLiveTreeMessageHandler(registry: TabTreeRegistry) {
  return async ({ tabId, frameId, message }: {
    tabId: number
    frameId: number
    message: LiveTreeMessage
  }): Promise<any> => {
    switch (message.type) {
      case "live-tree-initialize":
        return registry.initialize({ tabId, frameId, navigationKey: message.navigationKey, capture: message.capture })
      case "live-tree-replace":
        return registry.replace({ tabId, frameId, navigationKey: message.navigationKey, capture: message.capture })
      case "live-tree-patch":
        return registry.patch({ tabId, frameId, navigationKey: message.navigationKey, patches: message.patches })
      case "live-tree-caret-context":
        return registry.caretContext(tabId, message.locator)
      case "live-tree-initial-context":
        return registry.initialContext(tabId)
      case "live-tree-export":
        return registry.export(tabId)
      case "live-tree-release":
        return registry.detachFrame(tabId, frameId)
    }
  }
}
