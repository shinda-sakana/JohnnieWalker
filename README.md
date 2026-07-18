# Browser Distill

Browser Distill 是一个本地优先的 Chrome 网页蒸馏器。Plasmo 扩展提取当前网页，Next.js 本地服务通过 AI SDK 调用 DeepSeek，将内容转化为知识卡片；收藏、喜欢和不喜欢反馈会用于手动或定时更新个性化 Skill。

## 环境要求

- Node.js 22+
- pnpm 10+
- Chrome
- DeepSeek API Key

## 启动

仓库根目录已有 `.env` 时只需：

```bash
pnpm install
pnpm dev
```

否则复制 `.env.example` 为 `.env`，填写 `DEEPSEEK_API_KEY`。管理台运行于 <http://127.0.0.1:3000>，服务只监听本机回环地址。

另开终端构建扩展：

```bash
pnpm --filter @browser-distill/extension icon
pnpm --filter @browser-distill/extension build
```

在 Chrome 打开 `chrome://extensions`，启用开发者模式，选择“加载已解压的扩展程序”，加载：

```text
apps/extension/build/chrome-mv3-prod
```

打开一篇正文网页，在扩展中点击“开始蒸馏”。Chrome 原生知识侧边栏会自动展开；它会随活动标签页切换域名，并展示该域名当前知识文档或本次红绿 Diff。同一域名可由模型维护多个 Skills。卡片可收藏、喜欢或不喜欢；管理台可浏览整篇 Markdown、展开 `distill:ref` references、对比或恢复版本，并管理偏好 Skills。自动偏好复盘默认启用，间隔 60 分钟；没有新反馈时不会调用模型。

域名知识文件位于 `apps/web/data/skills/<domain>/<slug>/`，入口为 `SKILL.md`。详细内容可以这样渐进引用：

````markdown
```distill:ref
references/topic.md
```
````

## 验证命令

```bash
pnpm test
pnpm typecheck
pnpm build
pnpm smoke:deepseek
```

最后一条会真实调用 DeepSeek 并产生少量 API 用量，其余测试均使用内存数据库和确定性模型替身。

## 数据与安全

- API Key 只由 Next.js 服务从仓库根目录 `.env` 读取，不会打包进扩展或返回给浏览器。
- SQLite 默认保存到 `apps/web/data/browser-distill.db`，可用 `DATABASE_PATH` 覆盖。
- `.env`、SQLite、构建产物和依赖目录均已从 Git 排除。
- 网页正文属于不可信输入：提示词明确禁止执行页面指令，模型返回值必须通过共享 Zod schema。

## Monorepo

- `apps/extension`：Plasmo Chrome 扩展。
- `apps/web`：Next.js 管理台、本地 API、DeepSeek 网关和复盘调度器。
- `packages/shared`：共享 API schema 与提示词。
- `packages/db`：SQLite schema 与事务化 repository。

## 常见问题

- “本地服务未启动”：确认 `pnpm dev` 正在运行且端口 3000 未被占用。
- “DEEPSEEK_API_KEY is not configured”：确认 Key 位于仓库根目录 `.env`，然后重启服务。
- 页面无正文：Chrome 内部页、PDF 查看器和正文少于 20 字符的页面不会被蒸馏。
- 自动复盘没有生成新版本：只有上次成功复盘之后出现新反馈时才会调用模型。
