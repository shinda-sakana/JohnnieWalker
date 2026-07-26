import type { CompleteCandidate } from "./trie"

type Rectangle = Pick<DOMRect, "left" | "top" | "right" | "bottom">
type Size = { width: number; height: number }

export type PopupPlacement = {
  left: number
  top: number
  side: "above" | "below"
}

export type PopupRow = {
  id: string
  text: string
  shortcut?: string
  active: boolean
  position: number
  size: number
  selectable: boolean
  generating: boolean
  muted: boolean
}

export type PopupCandidate = CompleteCandidate & {
  selectable?: boolean
  generating?: boolean
}

export function toPopupRows(candidates: PopupCandidate[], highlightedEdgeId?: string): PopupRow[] {
  let selectablePosition = 0
  return candidates.map((candidate, index) => {
    const selectable = candidate.selectable !== false
    if (selectable) selectablePosition++
    const generating = candidate.generating === true
    return {
      id: candidate.id,
      text: candidate.text,
      shortcut: selectable && selectablePosition <= 3 ? String(selectablePosition) : undefined,
      active: candidate.id === highlightedEdgeId,
      position: index + 1,
      size: candidates.length,
      selectable,
      generating,
      muted: generating,
    }
  })
}

export function layoutPopup(caret: Rectangle, viewport: Size, popup: Size): PopupPlacement {
  const inset = 8
  const gap = 8
  const above = caret.top - popup.height - gap
  const side = above >= inset ? "above" : "below"
  const requestedTop = side === "above" ? above : caret.bottom + gap
  return {
    left: Math.max(inset, Math.min(caret.left, viewport.width - popup.width - inset)),
    top: Math.max(inset, Math.min(requestedTop, viewport.height - popup.height - inset)),
    side,
  }
}

export type CompletionPopup = {
  show(candidates: PopupCandidate[], highlightedEdgeId: string | undefined, caret: Rectangle): void
  showLoading(caret: Rectangle, text?: string): void
  close(): void
  destroy(): void
}

export type PreparationStage = "document-structure" | "knowledge-match" | "completion-generation"
export const copyForStage = (stage: PreparationStage) => ({
  "document-structure": "正在分析文档结构",
  "knowledge-match": "正在匹配相关知识",
  "completion-generation": "正在为你生成推荐输入",
})[stage]
export const loadingPopupText = copyForStage("completion-generation")

export function createCompletionPopup(callbacks: {
  onSelect(edgeId: string): void
  restoreSelection?(): void
}): CompletionPopup {
  const host = document.createElement("div")
  host.dataset.browserDistillCompletion = "true"
  host.style.cssText =
    "all:initial;position:fixed;z-index:2147483647;display:none;pointer-events:auto"
  const shadow = host.attachShadow({ mode: "closed" })
  const style = document.createElement("style")
  style.textContent = `
    :host{all:initial}
    .popup{width:min(480px,calc(100vw - 16px));max-height:min(50vh,420px);overflow:auto;
      box-sizing:border-box;padding:6px;border:1px solid #4b423a;border-radius:10px;
      background:#24201c;color:#f3e9dd;box-shadow:0 12px 30px rgba(0,0,0,.28);
      font:14px/1.45 Geist,"Segoe UI",sans-serif}
    .row{display:grid;grid-template-columns:24px minmax(0,1fr);gap:6px;padding:7px 8px;
      border-radius:6px;white-space:pre-wrap;overflow-wrap:anywhere}
    .row[data-active="true"]{background:#3b332d}
    .row[data-muted="true"],.row[data-muted="true"] .key{color:#8f847a}
    .key{color:#e49a4f;font-family:"Cascadia Code",monospace}
    .generating{margin-left:4px;color:#b9ada1}
    .help{padding:5px 8px 2px;color:#b9ada1;font-size:11px;border-top:1px solid #4b423a}
    .loading{display:flex;align-items:center;gap:10px;padding:10px 12px;white-space:nowrap}
    .spinner{width:14px;height:14px;box-sizing:border-box;border:2px solid #7d7065;
      border-top-color:#e49a4f;border-radius:50%;animation:spin 800ms linear infinite}
    @keyframes spin{to{transform:rotate(360deg)}}
    @media(prefers-reduced-motion:no-preference){.popup{transition:opacity 140ms ease}}
    @media(prefers-reduced-motion:reduce){.spinner{animation:none;border-top-color:#e49a4f}}
  `
  const list = document.createElement("div")
  list.className = "popup"
  list.setAttribute("role", "listbox")
  shadow.append(style, list)
  document.documentElement.append(host)

  const close = () => {
    host.style.display = "none"
    list.replaceChildren()
  }

  const position = (caret: Rectangle) => {
    host.style.display = "block"
    host.style.visibility = "hidden"
    const bounds = list.getBoundingClientRect()
    const placement = layoutPopup(
      caret,
      { width: window.innerWidth, height: window.innerHeight },
      { width: bounds.width, height: bounds.height },
    )
    host.style.left = `${placement.left}px`
    host.style.top = `${placement.top}px`
    host.style.visibility = "visible"
  }

  return {
    show(candidates, highlightedEdgeId, caret) {
      if (!candidates.length) {
        close()
        return
      }
      host.style.pointerEvents = "auto"
      list.replaceChildren()
      for (const row of toPopupRows(candidates, highlightedEdgeId)) {
        const item = document.createElement("div")
        item.className = "row"
        item.dataset.active = String(row.active)
        item.dataset.muted = String(row.muted)
        item.dataset.edgeId = row.id
        item.setAttribute("role", "option")
        item.setAttribute("aria-selected", String(row.active))
        item.setAttribute("aria-disabled", String(!row.selectable))
        item.setAttribute("aria-posinset", String(row.position))
        item.setAttribute("aria-setsize", String(row.size))
        const shortcut = document.createElement("span")
        shortcut.className = "key"
        shortcut.textContent = row.shortcut ?? "·"
        const text = document.createElement("span")
        text.textContent = row.text
        item.append(shortcut, text)
        item.addEventListener("pointerdown", event => {
          if (!row.selectable) return
          event.preventDefault()
          callbacks.restoreSelection?.()
          callbacks.onSelect(row.id)
        })
        if (row.generating) {
          const marker = document.createElement("span")
          marker.className = "generating"
          marker.textContent = "…"
          text.append(marker)
        }
        list.append(item)
      }
      const help = document.createElement("div")
      help.className = "help"
      help.textContent = "↑↓ 选择　Enter/数字确认　Esc 关闭"
      list.append(help)
      position(caret)
      list.querySelector<HTMLElement>('.row[data-active="true"]')?.scrollIntoView({
        block: "nearest",
      })
    },
    showLoading(caret, message = loadingPopupText) {
      host.style.pointerEvents = "none"
      list.replaceChildren()
      const loading = document.createElement("div")
      loading.className = "loading"
      loading.setAttribute("role", "status")
      loading.setAttribute("aria-live", "polite")
      const spinner = document.createElement("span")
      spinner.className = "spinner"
      spinner.setAttribute("aria-hidden", "true")
      const text = document.createElement("span")
      text.textContent = message
      loading.append(spinner, text)
      list.append(loading)
      position(caret)
    },
    close,
    destroy() {
      host.remove()
    },
  }
}
