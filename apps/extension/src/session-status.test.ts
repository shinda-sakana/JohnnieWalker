import { describe, expect, it } from "vitest"
import { sessionStatusView } from "./session-status"

describe("sessionStatusView", () => {
  it("presents active exploration progress", () => {
    expect(
      sessionStatusView({
        status: "reading",
        phase: "Exploring comments",
        toolCalls: 4,
        characters: 8200,
      }),
    ).toEqual({
      label: "正在探索网页",
      detail: "Exploring comments · 4 次探索 · 已读取 8,200 字符",
      terminal: false,
    })
  })

  it("presents failures as terminal", () => {
    expect(
      sessionStatusView({
        status: "failed",
        phase: "Failed",
        toolCalls: 2,
        characters: 10,
        error: "模型超时",
      }),
    ).toEqual({ label: "蒸馏失败", detail: "模型超时", terminal: true })
  })
})
