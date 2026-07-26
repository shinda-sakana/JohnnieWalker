import type { CompletionRequest, CompletionResponse, CompletionStreamEnvelope, CompletionStreamRequest } from "@browser-distill/shared"
import type { CompletionDebugSink } from "./debug"
export type PlaygroundProviderConfig={mode:"deterministic"|"real";delayMs:number;fail:boolean;candidates:string[]}
export function parsePlaygroundProviderConfig(text:string):PlaygroundProviderConfig { const value=JSON.parse(text) as Record<string,unknown>; const keys=Object.keys(value).sort(); const allowed=["candidates","delayMs","fail","mode"]; if(keys.some(key=>!allowed.includes(key)))throw new Error("Invalid playground config keys"); if(value.mode==="real")return{mode:"real",delayMs:0,fail:false,candidates:[]}; if(value.mode!=="deterministic")throw new Error("Invalid provider mode"); if(JSON.stringify(keys)!==JSON.stringify(allowed))throw new Error("Invalid playground config keys"); if(!Number.isInteger(value.delayMs)||Number(value.delayMs)<0||Number(value.delayMs)>10_000)throw new Error("Invalid delay"); if(typeof value.fail!=="boolean")throw new Error("Invalid failure flag"); if(!Array.isArray(value.candidates)||value.candidates.length<5||value.candidates.length>10||value.candidates.some(item=>typeof item!=="string"||!item.trim()||item.length>1_000)||new Set(value.candidates).size!==value.candidates.length)throw new Error("Invalid candidates"); return value as PlaygroundProviderConfig }
export function readPlaygroundProviderConfig(document:Pick<Document,"querySelector">){const node=document.querySelector("#browser-distill-completion-config");if(!node?.textContent)throw new Error("Playground provider config is missing");return parsePlaygroundProviderConfig(node.textContent)}
const wait=(delay:number,signal?:AbortSignal)=>new Promise<void>((resolve,reject)=>{if(signal?.aborted)return reject(new DOMException("Aborted","AbortError"));const timer=setTimeout(resolve,delay);signal?.addEventListener("abort",()=>{clearTimeout(timer);reject(new DOMException("Aborted","AbortError"))},{once:true})})
export function createPlaygroundCompletionProvider(read:()=>PlaygroundProviderConfig,sink:CompletionDebugSink,real:(input:CompletionRequest,signal?:AbortSignal)=>Promise<CompletionResponse>){return async(input:CompletionRequest,signal?:AbortSignal)=>{const config=read();sink("request","start",{mode:config.mode,anchor:input.anchorFingerprint,revision:input.revision,delayMs:config.delayMs});try{let response:CompletionResponse;if(config.mode==="real")response=await real(input,signal);else{await wait(config.delayMs,signal);if(config.fail)throw new Error("Playground forced failure");response={candidates:config.candidates,knowledgeUsed:false,sources:[],anchorFingerprint:input.anchorFingerprint,revision:input.revision}}sink("request","success",{candidateCount:response.candidates.length,anchor:input.anchorFingerprint,revision:input.revision});return response}catch(error){sink("request",(error as {name?:string}).name==="AbortError"?"abort":"failure",{message:(error as Error).message});throw error}}
}

export function createPlaygroundCompletionStream(
  read: () => PlaygroundProviderConfig,
  sink: CompletionDebugSink,
  real: (
    input: CompletionStreamRequest,
    handlers: { onEvent(event: CompletionStreamEnvelope): void; onError?(message: string): void },
    signal?: AbortSignal,
  ) => Promise<void>,
) {
  return async (
    input: CompletionStreamRequest,
    handlers: { onEvent(event: CompletionStreamEnvelope): void; onError?(message: string): void },
    signal?: AbortSignal,
  ) => {
    const config = read()
    sink("request", "start", { mode: config.mode, anchor: input.anchorFingerprint, revision: input.revision, delayMs: config.delayMs })
    if (config.mode === "real") return real(input, handlers, signal)
    await wait(config.delayMs, signal)
    if (config.fail) throw new Error("Playground forced failure")
    const scope = {
      sessionId: input.sessionId,
      requestFamilyId: input.requestFamilyId,
      anchorFingerprint: input.anchorFingerprint,
      pageContextVersion: input.pageContextVersion,
      trieRevision: input.trieRevision,
    }
    handlers.onEvent({ ...scope, phase: "fast-seed", event: { type: "preparation-status", stage: "document-structure" } })
    handlers.onEvent({ ...scope, phase: "fast-seed", event: { type: "preparation-status", stage: "knowledge-match" } })
    handlers.onEvent({ ...scope, phase: "fast-seed", event: { type: "preparation-status", stage: "completion-generation" } })
    const visibleCandidates = config.candidates.slice(0, 3)
    for (const [index, text] of visibleCandidates.entries()) {
      const candidateId = `fixture-${index + 1}`
      const phase = index === 0 ? "fast-seed" as const : "branch-expand" as const
      handlers.onEvent({ ...scope, phase, event: { type: "candidate-start", candidateId, baseRevision: input.trieRevision } })
      handlers.onEvent({ ...scope, phase, event: { type: "append", candidateId, sequence: 1, text } })
      handlers.onEvent({ ...scope, phase, event: { type: "terminal", candidateId, sequence: 2 } })
      if (index === 0) handlers.onEvent({ ...scope, phase, event: { type: "phase-complete", terminalCount: 1 } })
    }
    handlers.onEvent({ ...scope, phase: "branch-expand", event: { type: "phase-complete", terminalCount: visibleCandidates.length } })
    sink("request", "success", { candidateCount: visibleCandidates.length, anchor: input.anchorFingerprint, revision: input.revision })
  }
}
