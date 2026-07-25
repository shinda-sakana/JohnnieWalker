import { describe, expect, it } from "vitest"
import { SCENARIOS, validateScenario } from "./scenarios"

const valid = {
  id: "branching", name: "分支扩展", description: "沿公共前缀输入后到达分支",
  initialBlocks: ["项目已完成需求评审，下一步"], caret: { block: 0, offset: 13 },
  candidates: ["进入开发阶段。", "进入测试阶段。", "安排技术评审。", "同步项目风险。", "确认交付计划。"],
}

describe("completion scenarios", () => {
  it("accepts a five-candidate Chinese scenario", () => expect(validateScenario(valid).id).toBe("branching"))
  it.each([[], ["a", "b", "c", "d"], Array.from({ length: 11 }, (_, index) => `${index}`)])(
    "rejects candidate counts outside five through ten",
    candidates => expect(() => validateScenario({ ...valid, candidates })).toThrow(),
  )
  it("ships every diagnostic scenario with valid fixtures", () => {
    expect(SCENARIOS.map(validateScenario)).toHaveLength(11)
  })
})
