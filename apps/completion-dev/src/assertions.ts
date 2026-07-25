import type { CompletionDebugEntry } from "./diagnostics"
export type AssertionResult={id:string;label:string;status:"pending"|"passed"|"failed";detail:string}
export function evaluateAssertions(scenarioId:string,entries:CompletionDebugEntry[],expectedAdapter?:string):AssertionResult[]{
  let results:AssertionResult[]
  if(scenarioId==="matching-path"){const matchIndexes=entries.map((item,index)=>item.name==="external-input-matched"?index:-1).filter(index=>index>=0);const requests=entries.map((item,index)=>item.category==="request"&&item.name==="start"?index:-1).filter(index=>index>=0);const between=matchIndexes.length>=2&&requests.some(index=>index>matchIndexes[0]&&index<matchIndexes[1]);const after=matchIndexes.length>=2&&requests.some(index=>index>matchIndexes[1]);results=[{id:"no-request-before-branch",label:"单一路径不请求，分支处扩展",status:matchIndexes.length<2||!after?"pending":between?"failed":"passed",detail:`匹配 ${matchIndexes.length} 次，请求 ${requests.length} 次`}]}
  else if(scenarioId==="mismatch"){const mismatch=entries.findIndex(item=>item.name==="external-input-mismatched");const schedule=entries.slice(mismatch+1).find(item=>item.name==="schedule-prediction");results=[{id:"mismatch-idle-delay",label:"失配后等待 1000ms",status:mismatch<0||!schedule?"pending":schedule.data.delayMs===1000?"passed":"failed",detail:schedule?`delay=${schedule.data.delayMs}`:"等待调度事件"}]}
  else {const request=entries.some(item=>item.category==="request"&&item.name==="start");results=[{id:`${scenarioId}-activity`,label:"收到插件请求生命周期",status:request?"passed":"pending",detail:request?"已收到请求":"等待插件事件"}]}
  if(expectedAdapter){const checked=[...entries].reverse().find(item=>item.category==="anchor"&&item.name==="checked");const actual=checked?.data.adapter;results.push({id:"adapter-resolution",label:"使用预期编辑器适配器",status:!checked?"pending":actual===expectedAdapter?"passed":"failed",detail:checked?`预期 ${expectedAdapter}，实际 ${String(actual)}`:"等待 anchor 日志"})}
  return results
}
