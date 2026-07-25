import { expect, it, vi } from "vitest"
import { createPlaygroundCompletionProvider, parsePlaygroundProviderConfig } from "./playground-provider"
const candidates=["第一条候选文本内容足够长用于稳定测试","第二条候选文本内容足够长用于稳定测试","第三条候选文本内容足够长用于稳定测试","第四条候选文本内容足够长用于稳定测试","第五条候选文本内容足够长用于稳定测试"]
const request={pageUrl:"http://127.0.0.1",pageTitle:"dev",before:"",after:"",blocks:[],committedText:"",anchorFingerprint:"a",revision:3}
it("parses strict deterministic config",()=>expect(parsePlaygroundProviderConfig(JSON.stringify({mode:"deterministic",delayMs:0,fail:false,candidates}))).toMatchObject({mode:"deterministic",candidates}))
it("rejects extra fixture keys",()=>expect(()=>parsePlaygroundProviderConfig(JSON.stringify({mode:"deterministic",delayMs:0,fail:false,candidates,secret:true}))).toThrow())
it("returns fixture candidates with request identity",async()=>{const sink=vi.fn();const complete=createPlaygroundCompletionProvider(()=>({mode:"deterministic",delayMs:0,fail:false,candidates}),sink,vi.fn());await expect(complete(request)).resolves.toMatchObject({anchorFingerprint:"a",revision:3,candidates});expect(sink).toHaveBeenCalledWith("request","success",expect.anything())})
it("logs successful real API responses",async()=>{const sink=vi.fn();const response={candidates,knowledgeUsed:false,sources:[],anchorFingerprint:"a",revision:3};const complete=createPlaygroundCompletionProvider(()=>({mode:"real",delayMs:0,fail:false,candidates}),sink,vi.fn(async()=>response));await expect(complete(request)).resolves.toBe(response);expect(sink).toHaveBeenCalledWith("request","success",expect.objectContaining({candidateCount:5}))})
it("accepts real mode without deterministic fixture fields",()=>expect(parsePlaygroundProviderConfig(JSON.stringify({mode:"real"}))).toMatchObject({mode:"real"}))
