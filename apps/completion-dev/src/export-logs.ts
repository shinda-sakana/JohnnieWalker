import type { CompletionDebugEntry } from "./diagnostics"
export const serializeEntries = (entries: CompletionDebugEntry[]) => JSON.stringify(entries, null, 2)
export function downloadEntries(entries: CompletionDebugEntry[]) { const url=URL.createObjectURL(new Blob([serializeEntries(entries)],{type:"application/json"})); const anchor=document.createElement("a"); anchor.href=url; anchor.download=`completion-debug-${Date.now()}.json`; anchor.click(); URL.revokeObjectURL(url) }
