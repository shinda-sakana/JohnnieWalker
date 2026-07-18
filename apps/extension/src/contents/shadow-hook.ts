import type { PlasmoCSConfig } from "plasmo"

export const config: PlasmoCSConfig = {
  matches: ["<all_urls>"],
  run_at: "document_start",
  world: "MAIN",
}

const key = Symbol.for("browser-distill.closed-roots")
const page = window as typeof window & { [key]?: WeakMap<Element, ShadowRoot> }
if (!page[key]) {
  const roots = new WeakMap<Element, ShadowRoot>()
  const original = Element.prototype.attachShadow
  Object.defineProperty(page, key, { value: roots, configurable: false, enumerable: false })
  Element.prototype.attachShadow = function (init: ShadowRootInit) {
    const root = original.call(this, init)
    if (init.mode === "closed") roots.set(this, root)
    return root
  }
}
