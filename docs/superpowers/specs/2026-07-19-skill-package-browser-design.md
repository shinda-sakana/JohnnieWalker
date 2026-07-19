# 知识 Skill 包文件浏览器设计

## 目标

将管理后台“知识 Skills / 整篇预览”升级为完整的 Skill 包文件浏览器。用户可以通过目录树选择任意 Markdown 文件，在渲染预览与只读高亮源码之间切换，并通过 `distill:ref` 引用卡片跳转到目标文档。

## 页面布局

页面使用三层信息架构：

1. 左侧保留域名与 Skill 列表。
2. 当前 Skill 面板内部增加文件目录树。
3. 主内容区展示当前选中文档或版本 Diff。

桌面端目录树与文档区并排显示；窄屏下改为纵向排列。现有 Skill 选择、版本选择、比较版本、恢复版本和来源链接能力保持可用。

## 文件目录树

API 已返回当前版本完整 `files: Record<string, string>`，前端根据相对路径构建目录树，不增加数据库字段。

- `SKILL.md` 固定排在根目录第一位。
- 目录排在同级文件之前，其余节点按名称排序。
- `references/topic.md` 被拆成 `references` 目录与 `topic.md` 文件节点。
- 目录可以折叠；当前文件的祖先目录保持展开。
- 当前文件节点高亮，并显示完整相对路径提示。
- 切换 Skill 或版本时选择重置为 `SKILL.md`；如果历史数据缺少该文件，则选择排序后的第一个文件。
- 引用跳转会展开目标文件的祖先目录、选中目标并将内容区滚动到顶部。

目录树只接收服务端已经验证过的安全 Markdown 相对路径。前端仍把文件路径视为不可信显示数据，不拼接成本地文件系统路径。

## 文档视图

### Markdown 预览

继续使用 `react-markdown` 和 `remark-gfm`。当前文件独立渲染，不再使用 `expandedMarkdown` 将整个 Skill 包递归铺成一篇超长文档。

- 表格、列表、引用、行内代码和代码块沿用现有美化样式。
- 普通 HTTP(S) 链接在新标签页打开。
- 指向当前 Skill 包内 `.md` 文件的安全相对链接切换到该文件。
- 无法识别或不安全的相对链接按普通文本链接处理，不执行内部跳转。

### 源码视图

使用 CodeMirror 6 的 React 封装：

- `@uiw/react-codemirror`
- `@codemirror/lang-markdown`

编辑器配置为只读、不可修改文档、显示行号、Markdown 语法高亮、自动换行并使用与后台一致的暗色主题。切换文件时更新文档内容；当前版本不会因为查看源码产生任何写操作。

### 版本 Diff

版本 Diff 保留为独立顶层模式，继续展示当前版本与选择版本的整包展开文本 Diff。进入 Diff 时目录树仍可见但文件选择不影响 Diff；回到预览或源码时恢复此前选中的文件。

## `distill:ref` 兼容与归一化

服务端统一识别三种输入：

````markdown
```distill:ref
references/topic.md
```
````

```markdown
[distill:ref](references/topic.md)
```

```markdown
> distill:ref references/related-documents.md
```

后两种格式在 `normalizeDistillReferences` 中转换为标准 fenced `distill:ref` 代码块。带链接格式继续兼容可选的 blockquote 前缀。纯文本 blockquote 规则要求整行只包含 `> distill:ref <path>`，允许标签与路径之间有多个空格，不吞掉同行的其他说明文字。

归一化后的路径继续经过现有 `safePath` 检查、目标存在性校验和循环引用检测。因此新格式不能绕过目录穿越或缺失文件保护。

## 引用卡片渲染

Markdown 渲染前将标准 fenced 引用转换为一个内部 Markdown 链接标记，随后由 `react-markdown` 的自定义链接组件渲染为引用卡片。

卡片包含：

- 文档类型标识；
- 目标相对路径；
- 存在或缺失状态；
- “打开文档”按钮。

目标存在时点击调用前端文件选择回调，不触发页面导航。目标不存在时按钮禁用并展示明确状态。引用解析与展示逻辑放在独立纯函数模块中，避免耦合 React 组件，也便于测试三种历史格式。

## 组件边界

- `apps/web/src/server/skill-documents.ts`：新增纯文本 blockquote 引用的服务端归一化。
- `apps/web/src/app/knowledge-skills/skill-browser.ts`：目录树构建、排序、安全内部链接解析、预览引用转换等纯函数。
- `apps/web/src/app/knowledge-skills/preview.tsx`：Skill/版本/文件选择状态、目录树、Markdown 预览、CodeMirror 和 Diff 组合。
- `apps/web/src/app/globals.css`：三栏布局、目录树、引用卡片和编辑器容器样式。
- `apps/web/package.json`：增加 CodeMirror React 与 Markdown 语言依赖。

## 状态与错误处理

- API 请求期间保留上一个有效详情，并在新详情到达后重置文件选择。
- API 返回错误时显示错误状态，不把错误 JSON 当作 Detail 渲染。
- 当前文件在新版本中不存在时回退到 `SKILL.md`。
- 引用目标缺失、路径不安全或文件不是 Markdown 时不执行内部跳转。
- CodeMirror 仅在源码模式挂载，避免预览模式承担编辑器运行成本。
- 恢复版本成功后沿用现有页面刷新行为。

## 测试策略

- 服务端测试纯文本 blockquote 格式正常归一化、展开，并拒绝目录穿越和缺失目标。
- 纯函数测试多层目录构建、`SKILL.md` 排序、祖先目录识别和空文件集回退。
- 纯函数测试 fenced、链接和纯文本引用转换，以及普通代码块不被转换。
- 纯函数测试安全内部 Markdown 链接与外部链接分类。
- 组件通过类型检查和生产构建验证 CodeMirror 的只读配置与客户端加载边界。
- 运行现有 Skill 文档、版本 Diff、Web 和全仓回归测试。

## 验收标准

1. 当前 Skill 版本的所有 Markdown 文件以可折叠目录树展示。
2. 用户可以选择任意文件并在 Markdown 预览与只读高亮源码间切换。
3. 三种 `distill:ref` 格式都显示为引用卡片并能跳转到存在的目标文件。
4. 缺失或不安全引用不会跳转，也不会使页面崩溃。
5. 切换 Skill 或版本时默认回到 `SKILL.md`。
6. 版本 Diff、版本恢复和来源信息保持可用。
7. 目录树与文档区在桌面和窄屏布局中均可使用。
