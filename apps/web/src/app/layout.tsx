import Link from "next/link"
import "./globals.css"

export const metadata = { title: "Browser Distill", description: "Local AI webpage distillation" }

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <header>
          <Link href="/" className="brand">
            Browser Distill
          </Link>
          <nav>
            <Link href="/">概览</Link>
            <Link href="/cards">卡片</Link>
            <Link href="/knowledge-skills">知识 Skills</Link>
            <Link href="/read-sessions">读取会话</Link>
            <Link href="/skills">偏好 Skills</Link>
            <Link href="/settings">设置</Link>
          </nav>
        </header>
        <main>{children}</main>
      </body>
    </html>
  )
}
