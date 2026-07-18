import type { FeedbackPatch, KnowledgeCard, PageInput } from "@browser-distill/shared"
const base="http://127.0.0.1:3000/api"
async function request<T>(path:string,init?:RequestInit):Promise<T>{let response:Response;try{response=await fetch(`${base}${path}`,{...init,headers:{"Content-Type":"application/json",...init?.headers}})}catch{throw new Error("本地服务未启动，请先运行 pnpm dev")}const data=await response.json();if(!response.ok)throw new Error(data.error??"请求失败");return data}
export const api={health:()=>request<{ok:boolean}>("/health"),distill:(page:PageInput)=>request<{cards:KnowledgeCard[]}>("/distill",{method:"POST",body:JSON.stringify(page)}),feedback:(id:string,patch:FeedbackPatch)=>request<{card:KnowledgeCard}>(`/cards/${id}/feedback`,{method:"PATCH",body:JSON.stringify(patch)})}
