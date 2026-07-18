export default function Options() {
  return (
    <main style={{ fontFamily: "system-ui", padding: 32 }}>
      <h1>Browser Distill 设置</h1>
      <p>模型、Skills 和复盘设置由本地管理台统一管理。</p>
      <button onClick={() => chrome.tabs.create({ url: "http://127.0.0.1:3000/settings" })}>
        打开本地管理台
      </button>
    </main>
  )
}
