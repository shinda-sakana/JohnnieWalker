import Link from "next/link"
import "@xyflow/react/dist/style.css"
import "./globals.css"
import { Icon, type IconName } from "./semantic-icon"

export const metadata = {
  title: "JohnnieWalker",
  description: "Local AI webpage distillation",
}

const navigation = [
  ["/", "概览", "dashboard"],
  ["/cards", "知识卡片", "cards"],
  ["/knowledge-skills", "知识 Skills", "skill"],
  ["/read-sessions", "蒸馏会话", "session"],
  ["/writing-tasks", "写作任务", "document"],
  ["/skills", "偏好 Skills", "preferences"],
  ["/settings", "设置", "settings"],
] as const satisfies ReadonlyArray<readonly [string, string, IconName]>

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
              {navigation.map(([href, label, iconName]) => (
                <Link href={href} key={href}>
                  <Icon name={iconName} size={18} />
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
