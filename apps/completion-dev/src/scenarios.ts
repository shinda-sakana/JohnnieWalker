export type EditorKind = "native" | "contenteditable" | "feishu" | "yuque" | "dingtalk"

export type EditorScenario = {
  id: string
  name: string
  description: string
  initialBlocks: string[]
  caret: { block: number; offset: number }
  candidates: string[]
}

const suggestions = [
  "进入开发阶段，并在本周内完成核心模块拆分、接口定义与负责人确认，确保后续工作可以并行推进。",
  "进入测试阶段，优先覆盖关键业务路径和异常分支，同时补齐回归用例与验收记录，降低发布风险。",
  "安排技术评审，集中确认数据结构、兼容方案和性能边界，并将最终结论同步到项目文档中。",
  "同步项目风险，明确当前依赖、可能延期的环节以及对应缓解措施，方便相关成员提前协调资源。",
  "确认交付计划，根据剩余工作量重新校准里程碑、验收标准和上线窗口，并落实各节点负责人。",
]

const make = (id: string, name: string, description: string, text = "项目已完成需求评审，下一步") =>
  ({ id, name, description, initialBlocks: [text, "团队将根据结论继续推进后续工作。"], caret: { block: 0, offset: text.length }, candidates: suggestions })

export function validateScenario(value: unknown): EditorScenario {
  if (!value || typeof value !== "object") throw new Error("Scenario must be an object")
  const item = value as Partial<EditorScenario>
  if (!item.id?.trim() || !item.name?.trim() || !item.description?.trim()) throw new Error("Scenario identity is required")
  if (!Array.isArray(item.initialBlocks) || !item.initialBlocks.length || item.initialBlocks.some(block => typeof block !== "string" || !block.trim())) throw new Error("Scenario blocks are invalid")
  if (!item.caret || !Number.isInteger(item.caret.block) || !Number.isInteger(item.caret.offset) || item.caret.block! < 0 || item.caret.block! >= item.initialBlocks.length || item.caret.offset! < 0 || item.caret.offset! > item.initialBlocks[item.caret.block!].length) throw new Error("Scenario caret is invalid")
  if (!Array.isArray(item.candidates) || item.candidates.length < 5 || item.candidates.length > 10 || item.candidates.some(candidate => typeof candidate !== "string" || !candidate.trim()) || new Set(item.candidates).size !== item.candidates.length) throw new Error("Scenario candidates must contain 5-10 unique strings")
  return item as EditorScenario
}

export const SCENARIOS: EditorScenario[] = [
  make("idle", "空闲生成", "停留一秒后发起首次预测"),
  make("matching-path", "匹配路径", "匹配单一路径时不重复请求"),
  make("branching", "分支扩展", "到达分支节点时立即扩展"),
  make("mismatch", "失配重试", "输入失配后等待一秒重新预测"),
  make("caret-move", "移动光标", "移动光标后清空字典树"),
  make("replacement", "选区替换", "替换已有选区应当判定为失配"),
  make("paste", "粘贴文本", "验证粘贴产生的纯插入事务"),
  make("ime", "输入法组合", "组合期间不消费字典树"),
  make("keyboard", "键盘选择", "验证数字、方向键、回车和退出"),
  make("delayed-cancel", "延迟取消", "延长响应时间后移动光标，验证旧请求被取消"),
  make("failure", "失败退避", "强制请求失败并观察退避重试"),
].map(validateScenario)
