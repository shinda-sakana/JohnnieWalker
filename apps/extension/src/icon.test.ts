import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import sharp from "sharp"
import { describe, expect, it } from "vitest"

describe("extension icon", () => {
  it("uses a nearest-neighbor pixel grid with the approved malt construction", async () => {
    const root = resolve(import.meta.dirname, "..")
    const script = await readFile(resolve(root, "scripts/create-icon.mjs"), "utf8")

    expect(script).toContain("#24201c")
    expect(script).toContain("#c96f45")
    expect(script).toContain("#f3e9dd")
    expect(script).toContain("#e49a4f")
    expect(script).toContain("#c94a3f")
    expect(script).toContain('<svg width="96" height="96" viewBox="0 0 512 512"')
    expect(script).toContain("M197 78h118v73")
    expect(script).toContain("kernel: sharp.kernel.nearest")
    expect(script).toContain('id="bottle"')
    expect(script).toContain('id="diagonal-label"')
    expect(script).toContain('id="malt-stalk"')
    expect(script).toContain('id="curved-stalk"')
    expect(script).toContain('id="barley-awns"')
    expect(script).toContain('id="main-label"')
    expect(script).toContain('id="label-stripe"')
    const malt = script.match(/<g id="malt-stalk"[\s\S]*?<\/g>/)?.[0]
    expect(malt).toContain('fill="#e49a4f"')
    expect(malt).not.toContain("#24201c")
    expect(script).not.toContain("M256 446V328")
    expect(script).not.toContain('id="open-book"')
    expect(script).not.toContain('id="knowledge-sprout"')
    expect(script).not.toContain("linearGradient")

    const metadata = await sharp(resolve(root, "assets/icon.png")).metadata()
    expect(metadata).toMatchObject({ width: 512, height: 512, format: "png" })

    const { data, info } = await sharp(resolve(root, "assets/icon.png"))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    const colors = new Set<string>()
    const alpha = new Set<number>()
    for (let offset = 0; offset < data.length; offset += info.channels) {
      alpha.add(data[offset + 3])
      if (data[offset + 3] === 255)
        colors.add(
          `#${[data[offset], data[offset + 1], data[offset + 2]]
            .map(value => value.toString(16).padStart(2, "0"))
            .join("")}`,
        )
    }
    expect([...alpha].sort((a, b) => a - b)).toEqual([0, 255])
    expect([...colors].sort()).toEqual(["#24201c", "#c94a3f", "#c96f45", "#e49a4f", "#f3e9dd"])
  })

  it("shares the generated icon with both product brand areas", async () => {
    const extensionRoot = resolve(import.meta.dirname, "..")
    const repoRoot = resolve(extensionRoot, "../..")
    const extensionIcon = resolve(extensionRoot, "assets/icon.png")
    const webIcon = resolve(repoRoot, "apps/web/public/johnniewalker-icon.png")
    const popup = await readFile(resolve(extensionRoot, "popup.tsx"), "utf8")

    expect(existsSync(webIcon)).toBe(true)
    expect(await readFile(webIcon)).toEqual(await readFile(extensionIcon))
    expect(popup).toContain('import iconUrl from "url:./assets/icon.png"')
    expect(popup).toContain('<img className="brand-mark" src={iconUrl} alt="" />')
    expect(popup).not.toContain('<span className="brand-mark"')
  })

  it("uses semantic icons for approved extension actions", async () => {
    const root = resolve(import.meta.dirname, "..")
    const popup = await readFile(resolve(root, "popup.tsx"), "utf8")
    const sidepanel = await readFile(resolve(root, "src/sidepanel.tsx"), "utf8")
    const options = await readFile(resolve(root, "options.tsx"), "utf8")

    for (const name of ["settings", "distill", "panel", "favorite", "like", "dislike"]) {
      expect(popup).toContain(`<Icon name="${name}" />`)
    }
    expect(options).toContain('<Icon name="settings" />')
    expect(popup.match(/aria-pressed=/g)).toHaveLength(3)
    expect(popup.match(/title=/g)).toHaveLength(3)
    expect(popup).toContain("编写文章")
    expect(popup).not.toContain("打开知识侧边栏")
    expect(popup).not.toContain("void openPanel().catch")
    expect(sidepanel).toContain("实时预测补全")
    expect(sidepanel).toContain("插入原位置")
    expect(sidepanel).not.toContain("刷新当前域名")
  })

  it("maps every semantic name to the approved Ant Design outlined component", async () => {
    const source = await readFile(resolve(import.meta.dirname, "icon.tsx"), "utf8")
    const mapping = {
      dashboard: "DashboardOutlined",
      cards: "AppstoreOutlined",
      skill: "ReadOutlined",
      session: "HistoryOutlined",
      preferences: "SlidersOutlined",
      settings: "SettingOutlined",
      save: "SaveOutlined",
      restore: "RollbackOutlined",
      refresh: "ReloadOutlined",
      document: "FileTextOutlined",
      diff: "DiffOutlined",
      distill: "ExperimentOutlined",
      panel: "LayoutOutlined",
      favorite: "StarOutlined",
      like: "LikeOutlined",
      dislike: "DislikeOutlined",
    } as const

    for (const [name, component] of Object.entries(mapping)) {
      expect(source).toContain(`${name}: ${component}`)
    }
    expect(source).toContain('from "@ant-design/icons"')
    expect(source).not.toContain('from "url:')
    expect(source).not.toContain("--icon-url")
  })
})
