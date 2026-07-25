import { expect, it } from "vitest"
import { evaluateAssertions } from "./assertions"
const entry=(name:string,data:Record<string,unknown>={})=>({sequence:1,timestamp:1,source:"extension" as const,category:(name==="start"?"request":"input") as "request"|"input",name,data})
it("passes a matching path when expansion follows two matches",()=>expect(evaluateAssertions("matching-path",[entry("external-input-matched"),entry("external-input-matched"),entry("start")])[0].status).toBe("passed"))
it("ignores the initial request before matching begins",()=>expect(evaluateAssertions("matching-path",[entry("start"),entry("external-input-matched"),entry("external-input-matched"),entry("start")])[0].status).toBe("passed"))
it("fails mismatch when idle delay is wrong",()=>expect(evaluateAssertions("mismatch",[entry("external-input-mismatched"),{...entry("schedule-prediction",{delayMs:250}),category:"effect"}])[0].status).toBe("failed"))
it("fails when a vendor mock resolves through the wrong adapter",()=>expect(evaluateAssertions("idle",[{...entry("checked",{adapter:"contenteditable"}),category:"anchor"}],"playground-yuque").at(-1)?.status).toBe("failed"))
