import { config } from "dotenv"
import { resolve } from "node:path"
import { createDeepSeekGateway } from "../src/server/model"
import { buildDistillPrompt, domainDistillResultSchema } from "@browser-distill/shared"

async function main() {
  config({ path: resolve(process.cwd(), "../../.env"), quiet: true })
  const page = {
    title: "Browser Distill smoke test",
    url: "https://example.com/smoke",
    content:
      "Knowledge distillation turns a long source into concise, structured ideas that are easier to review and remember.",
  }
  const result = domainDistillResultSchema.parse(
    await createDeepSeekGateway().distill(buildDistillPrompt(page, [])),
  )
  console.log(
    `DeepSeek smoke passed: ${result.skillOperations.length} skill operation(s) returned.`,
  )
}
main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
