import type { PageInput } from "@browser-distill/shared"
export function normalizePageText(value: string) {
  const text = value.replace(/\s+/g, " ").trim()
  if (text.length < 20) throw new Error("This page has no readable content")
  return text.slice(0, 120_000)
}

export function toPageInput(value: {
  title?: string
  url?: string
  content?: string
  description?: string
}): PageInput {
  const title = value.title?.trim()
  if (!title) throw new Error("This page has no title")

  const url = new URL(value.url ?? "")
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only http and https pages can be distilled")
  }

  return {
    title: title.slice(0, 500),
    url: url.toString(),
    content: normalizePageText(value.content ?? ""),
    description: value.description?.slice(0, 2_000),
  }
}

export async function extractCurrentPage(): Promise<PageInput> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab.id) throw new Error("No active tab")
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const clone = document.body.cloneNode(true) as HTMLElement
      clone
        .querySelectorAll("script,style,noscript,nav,footer,header,aside,form,button,svg")
        .forEach(el => el.remove())
      return {
        title: document.title,
        url: location.href,
        description: (document.querySelector('meta[name="description"]') as HTMLMetaElement)
          ?.content,
        content: clone.innerText,
      }
    },
  })
  return toPageInput(result ?? {})
}
