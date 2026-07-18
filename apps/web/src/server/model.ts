import { createOpenAI } from "@ai-sdk/openai"
import { generateText } from "ai"
import { distillResultSchema, reviewResultSchema } from "@browser-distill/shared"
import type { ModelGateway } from "./services"

export function createDeepSeekGateway(apiKey=process.env.DEEPSEEK_API_KEY): ModelGateway {
  const requireKey=()=>{if(!apiKey)throw new Error("DEEPSEEK_API_KEY is not configured")}
  const provider=createOpenAI({apiKey:apiKey ?? "missing",baseURL:process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com"})
  const model=provider.chat(process.env.DEEPSEEK_MODEL ?? "deepseek-chat")
  const parseJson=(text:string)=>JSON.parse(text.replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/,"").trim())
  return {
    async distill(prompt){requireKey();const result=await generateText({model,prompt:`${prompt}\n\nReturn only JSON with this exact shape: {"cards":[{"title":"...","summary":"...","keyPoints":["..."],"tags":["..."],"sourceContext":"..."}]}.`});return distillResultSchema.parse(parseJson(result.text))},
    async review(prompt){requireKey();const result=await generateText({model,prompt:`${prompt}\n\nReturn only JSON with this exact shape: {"skillName":"...","content":"...","rationale":"..."}.`});return reviewResultSchema.parse(parseJson(result.text))}
  }
}
