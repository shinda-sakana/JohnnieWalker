# Completion Dev Playground

该应用是已安装浏览器插件的测试宿主页，不包含补全逻辑副本。

1. 运行 `pnpm --filter @browser-distill/extension dev`。
2. 在 Chrome 扩展开发者模式加载 `apps/extension/build/chrome-mv3-dev`。
3. 运行 `pnpm dev:completion`。
4. 打开 `http://127.0.0.1:4173/?completionDebug=1`。
5. 确认页面显示“插件日志已连接”，再选择编辑器和场景。

确定性模式不需要后端；真实 API 模式需要同时运行 `pnpm dev`。匹配单一路径时不应出现新请求，到达分支后应立即扩展；失配和移动光标会重新等待 1 秒；组合输入只在提交后处理；失败场景展示指数退避。右侧可筛选、暂停、复制或导出最近 2,000 条结构化日志。
