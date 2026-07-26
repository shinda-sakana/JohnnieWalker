import { describe, expect, it, vi } from "vitest"
import { createDomDebugSink, isCompletionDebugPage } from "./debug"
const doc=(marker:boolean)=>({querySelector:(selector:string)=>marker&&selector.includes("browser-distill")?{}:null}) as unknown as Document
describe("completion debug gate",()=>{
  it.each([["https://feishu.cn/?completionDebug=1",true,false],["http://127.0.0.1:4173/",true,false],["http://127.0.0.1:4173/?completionDebug=1",false,false],["http://127.0.0.1:4173/?completionDebug=1",true,true]] as const)("gates %s marker %s",(url,marker,expected)=>expect(isCompletionDebugPage(new URL(url),doc(marker))).toBe(expected))
  it("emits bounded sanitized details",()=>{ const dispatchEvent=vi.fn(); const sink=createDomDebugSink({dispatchEvent,CustomEvent:class{constructor(public type:string,public init:unknown){}}} as never); sink("request","start",{token:"secret",text:"x".repeat(600)}); expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({type:"browser-distill:completion-debug"})) })
  it("never emits form secrets or full knowledge files",()=>{const dispatchEvent=vi.fn();const sink=createDomDebugSink({dispatchEvent,CustomEvent:class{constructor(public type:string,public init:any){}}} as never);sink("request","prepared",{password:"secret",formValue:"private",files:{"SKILL.md":"full body"},skillIds:["safe-id"]});const detail=(dispatchEvent.mock.calls[0][0] as any).init.detail;expect(JSON.stringify(detail)).not.toContain("secret");expect(JSON.stringify(detail)).not.toContain("full body");expect(detail.data.skillIds).toEqual(["safe-id"])})
})
