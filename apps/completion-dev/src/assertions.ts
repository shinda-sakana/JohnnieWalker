import type { CompletionDebugEntry } from "./diagnostics"
export type AssertionResult={id:string;label:string;status:"pending"|"passed"|"failed";detail:string}
export function evaluateAssertions(scenarioId:string,entries:CompletionDebugEntry[]):AssertionResult[]{
  if(scenarioId==="matching-path"){const matches=entries.filter(item=>item.name==="external-input-matched");const request=entries.findIndex(item=>item.category==="request"&&item.name==="start");return[{id:"no-request-before-branch",label:"单一路径不请求，分支处扩展",status:matches.length<2?"pending":request>entries.indexOf(matches[1])?"passed":"failed",detail:`匹配 ${matches.length} 次，请求位置 ${request}`}]}
  if(scenarioId==="mismatch"){const mismatch=entries.findIndex(item=>item.name==="external-input-mismatched");const schedule=entries.slice(mismatch+1).find(item=>item.name==="schedule-prediction");return[{id:"mismatch-idle-delay",label:"失配后等待 1000ms",status:mismatch<0||!schedule?"pending":schedule.data.delayMs===1000?"passed":"failed",detail:schedule?`delay=${schedule.data.delayMs}`:"等待调度事件"}]}
  const request=entries.some(item=>item.category==="request"&&item.name==="start")
  return[{id:`${scenarioId}-activity`,label:"收到插件请求生命周期",status:request?"passed":"pending",detail:request?"已收到请求":"等待插件事件"}]
}
