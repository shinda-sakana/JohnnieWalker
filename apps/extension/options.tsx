import "./options.css"
import { Icon } from "./src/icon"

export default function Options() {
  return (
    <main className="options-shell">
      <span className="options-mark" aria-hidden="true">
        B
      </span>
      <span className="eyebrow">JohnnieWalker</span>
      <h1>扩展设置</h1>
      <p>模型、Skills 与复盘配置均由本地管理后台统一管理。</p>
      <button onClick={() => chrome.tabs.create({ url: "http://127.0.0.1:3000/settings" })}>
        <span className="icon-label">
          <Icon name="settings" />
          打开本地管理后台
        </span>
      </button>
    </main>
  )
}
