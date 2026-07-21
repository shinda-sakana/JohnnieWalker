import Link from "next/link"
import "@xyflow/react/dist/style.css"
import "./globals.css"

export const metadata = {
  title: "JohnnieWalker",
  description: "Local AI webpage distillation",
}

const navigation = [
  ["/", "概览"],
  ["/cards", "知识卡片"],
  ["/knowledge-skills", "知识 Skills"],
  ["/read-sessions", "蒸馏会话"],
  ["/skills", "偏好 Skills"],
  ["/settings", "设置"],
] as const

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <div className="app-shell">
          <aside className="app-rail">
            <Link href="/" className="brand" aria-label="JohnnieWalker 首页">
              <img className="brand-mark" src="/johnniewalker-icon.png" alt="" />
              <span>
                <strong>JohnnieWalker</strong>
                <small>Knowledge workspace</small>
              </span>
            </Link>
            <nav aria-label="主导航">
              {navigation.map(([href, label]) => (
                <Link href={href} key={href}>
                  {label}
                </Link>
              ))}
            </nav>
            <p className="rail-note">Local-first knowledge distillation</p>
          </aside>
          <main className="app-content">{children}</main>
        </div>
      </body>
    </html>
  )
}
