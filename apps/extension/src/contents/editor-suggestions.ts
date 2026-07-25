import type { PlasmoCSConfig } from "plasmo"
import { api } from "../api"
import { createCompletionController } from "../completion/controller"
import {
  createContentEditableAdapter,
  createNativeControlAdapter,
} from "../completion/native-adapters"
import { createCompletionPopup } from "../completion/popup"
import { createSiteAdapters } from "../completion/site-adapters"

export const config: PlasmoCSConfig = {
  matches: ["http://*/*", "https://*/*"],
  all_frames: true,
  run_at: "document_idle",
}

const adapters = [
  ...createSiteAdapters(location.href),
  createNativeControlAdapter(),
  createContentEditableAdapter(),
]

let controller: ReturnType<typeof createCompletionController>
const popup = createCompletionPopup({
  onSelect: edgeId => controller.select(edgeId),
})
controller = createCompletionController({
  adapters,
  popup,
  complete: api.complete,
})
controller.start()

window.addEventListener("pagehide", () => controller.destroy(), { once: true })
