# JohnnieWalker

JohnnieWalker 是一个本地优先的 Chrome 网页知识蒸馏工具。浏览器扩展冻结当前页面快照，本地 Next.js 服务通过 AI SDK 调用 DeepSeek，让文档 Agent 按结构逐步探索内容，再生成可持续迭代、带 references 和版本历史的知识 Skills。

## 环境要求

- Node.js 22+
- pnpm 10+
- Chrome
- DeepSeek API Key

## 启动

在仓库根目录的 `.env` 中配置 `DEEPSEEK_API_KEY`，然后运行：

```bash
pnpm install
pnpm dev
```

管理后台地址是 <http://127.0.0.1:3000>。服务只监听本机回环地址。

另开终端构建扩展：

```bash
pnpm --filter @browser-distill/extension build
```

在 Chrome 打开 `chrome://extensions`，启用开发者模式，选择“加载已解压的扩展程序”，加载：

```text
apps/extension/build/chrome-mv3-prod
```

每次重新构建扩展后，都需要在 `chrome://extensions` 点击该扩展的“重新加载”。点击扩展图标会显示操作弹窗；点击“打开知识侧边栏”或“开始蒸馏”会打开 Chrome 原生 Side Panel，而不是网页内侧栏。

## 渐进式文档读取

点击“开始蒸馏”后，扩展会一次性捕获用户当时可见页面的稳定快照并分块上传到服务端。快照包含：

- 普通 DOM、开放 Shadow DOM，以及在钩子安装后创建的封闭 Shadow DOM。
- 同源 iframe 的内容和跨域 iframe 边界标记。
- 当前表单值、语义角色、可见文本和安全属性。
- 页面标题、URL 与分类所需元数据。

服务端保存压缩快照，因此页面刷新或内容后续变化不会让读取错位。文档 Agent 先看到页面分类和顶栏、正文、评论区等结构摘要，再通过工具读取区域、展开节点、翻页、搜索和查看上下文。超出单次上限的节点使用带签名游标的省略标签表示，模型可按需继续披露。

封闭 Shadow DOM 有浏览器自身限制：扩展主世界钩子加载之前已经创建且没有公开引用的 closed root 无法追溯，会标记为 `closed-unavailable`。懒加载但尚未出现在 DOM 中的内容不会进入快照。

侧边栏会展示当前阶段、探索次数和已读取字符数，成功后自动刷新知识 Skill 并显示红绿 Diff。管理后台的“读取会话”页面可以检查工具事件、节点与错误，并基于同一快照重跑。

## 蒸馏会话管理

管理后台的“蒸馏会话”页面会为每次渐进式蒸馏保存完整的可公开观测记录：Agent 系统指令和探索目标、模型每轮公开文本、工具调用参数、文档返回、最终证据上下文，以及本次生成的知识卡片和 Skills 版本变更。

- 左侧可按运行状态和域名筛选会话。
- 时间线使用不同颜色区分模型对话、访问请求、文档返回和错误。
- 大段网页返回默认折叠，可按需展开查看完整结构化内容和节点 ID。
- “最终蒸馏产物”区域分别展示证据、卡片和 Skills，并可跳转到 Skill 版本 Diff。
- 使用“原快照重跑”会创建一条新会话，旧记录不会被覆盖。

系统不会保存 API Key、请求头、供应商原始响应或模型隐藏推理。单条 Agent 消息最大保存 256 KiB，超过限制会保留安全预览、原始字符数和截断标记。功能升级前的历史会话仍可通过已有文档访问事件展示兼容时间线。

## Skills 与版本

同一域名可以有多个 Skills，模型会根据用户要求决定新增或更新。每个 Skill 的入口是 `SKILL.md`，详细材料放在 `references/`，使用以下代码块渐进引用：

````markdown
```distill:ref
references/topic.md
```
````

后台“知识 Skills”页面可一次性展开并美化预览完整 Markdown，也可比较和恢复历史版本。

当用户在蒸馏页面时填写了明确的“蒸馏要求”，知识蒸馏提交后会独立复盘该要求：以页面的 `kind + family` 类型为主要维度，结合规范化根域名和已有偏好 Skills，按需新增、补充或保持不变。偏好复盘失败不会回滚已经提交的知识 Skill。知识卡片保留收藏功能，不再提供点赞、点踩或定时反馈复盘。

## 验证命令

### 文档编辑提示

扩展会在受支持的编辑器光标停止输入 1 秒后，从全部当前知识 Skills 检索相关内容并生成候选。
候选以压缩字典树逐段插入，支持数字键 1/2/3、方向键、Enter 和 Esc；中文输入法组词期间不会
拦截按键。密码、支付和显式敏感编辑区域不会启用补全。

本地验收页位于 `apps/extension/fixtures/editor-suggestions.html`。分别运行 `pnpm dev`、
`pnpm --filter @browser-distill/extension build` 和
`python -m http.server 4173 --directory apps/extension/fixtures`，然后在 Chrome 中加载
`apps/extension/build/chrome-mv3-prod` 并打开 `http://127.0.0.1:4173/editor-suggestions.html`。
飞书、语雀和钉钉的发布检查记录在 `docs/testing/document-editing-suggestions.md`。光标附近的
有限上下文会发送到本地 Next.js 服务，再由当前配置的模型网关处理。

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm smoke:progressive
pnpm smoke:deepseek
```

`smoke:progressive` 使用内存数据库验证快照上传、Shadow DOM 边界、后台探索事件和最终蒸馏编排，不消耗 API。`smoke:deepseek` 会真实调用 DeepSeek 并产生少量 API 用量。

浏览器人工验证页位于 `apps/extension/fixtures/progressive-reader.html`。通过本地 HTTP 服务打开它，再执行蒸馏，可同时检查开放/封闭 Shadow DOM、评论区与表单当前值。

## 数据与安全

- API Key 只由 Next.js 服务从仓库根目录 `.env` 读取，不会打包进扩展或返回浏览器。
- SQLite 默认保存在 `apps/web/data/browser-distill.db`，可用 `DATABASE_PATH` 覆盖。
- 页面内容被视为不可信输入；模型提示明确禁止执行页面指令，模型结果必须通过 Zod schema。
- 单份快照默认最大 20 MiB，上传分块会校验数量、总长度和 SHA-256。

## Monorepo

- `apps/extension`：Plasmo Chrome 扩展、快照捕获、上传与原生侧边栏。
- `apps/web`：Next.js 管理后台、本地 API、文档 Agent 与 DeepSeek 网关。
- `packages/document-reader`：独立的捕获契约、分类、结构预解析和渐进披露模块。
- `packages/shared`：共享 API schema 与提示词。
- `packages/db`：SQLite schema、压缩快照与事务化 repository。

## 常见问题

- 点击扩展只有小弹窗：这是 Chrome Action Popup。点击弹窗里的“打开知识侧边栏”；如没有该按钮，请重新构建扩展并在扩展管理页重新加载。
- “本地服务未启动”：确认 `pnpm dev` 正在运行，且端口 3000 未被占用。
- `DEEPSEEK_API_KEY is not configured`：确认 Key 位于仓库根目录 `.env`，然后重启服务。
- 读取失败：在管理后台打开“读取会话”查看具体阶段和工具事件，可直接使用原快照重跑。
