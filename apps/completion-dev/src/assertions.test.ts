import { expect, it } from "vitest"
import { evaluateAssertions } from "./assertions"
const entry=(name:string,data:Record<string,unknown>={})=>({sequence:1,timestamp:1,source:"extension" as const,category:(name==="start"?"request":"input") as "request"|"input",name,data})
it("passes a matching path when expansion follows two matches",()=>expect(evaluateAssertions("matching-path",[entry("external-input-matched"),entry("external-input-matched"),entry("start")])[0].status).toBe("passed"))
it("fails mismatch when idle delay is wrong",()=>expect(evaluateAssertions("mismatch",[entry("external-input-mismatched"),{...entry("schedule-prediction",{delayMs:250}),category:"effect"}])[0].status).toBe("failed"))
