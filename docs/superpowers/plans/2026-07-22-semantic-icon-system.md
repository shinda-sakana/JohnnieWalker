# Semantic Icon System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a restrained, accessible, local SVG icon system to the Next.js admin UI and Chrome extension without changing business behavior.

**Architecture:** Keep one approved set of 16 iconfont.cn SVGs copied into each app's asset pipeline. Each app owns a thin typed `Icon` renderer because Next.js public assets and Plasmo URL imports have different bundling rules; semantic names, artwork, sizing, and accessibility rules remain identical.

**Tech Stack:** React, TypeScript, Next.js App Router, Plasmo, CSS, Vitest, local SVG assets.

## Global Constraints

- Use 16 approved lightweight linear SVGs: `dashboard`, `cards`, `skill`, `session`, `preferences`, `settings`, `save`, `restore`, `refresh`, `document`, `diff`, `distill`, `panel`, `favorite`, `like`, and `dislike`.
- Obtain SVGs only through the named `iconfont-downloader` workflow; show search results and wait for explicit user selection before downloading.
- Use 16px icons by default and 18px icons in the primary Web navigation.
- Use icon plus visible text for navigation and primary actions.
- Use icon-only buttons for favorite, like, and dislike; keep Chinese `aria-label`, `title`, and `aria-pressed` state.
- Keep icon-only hit targets at least 38×38px.
- Do not add runtime icon fonts, remote CDN requests, a third-party icon component library, or decorative content icons.
- Do not change APIs, data structures, business behavior, information architecture, or existing copy beyond removing visible favorite/like/dislike button text.

---

### Task 1: Acquire and validate the approved SVG set

**Files:**
- Create: `apps/web/public/icons/*.svg`
- Create: `apps/extension/src/assets/icons/*.svg`
- Create: `apps/web/src/app/icon.test.ts`

**Interfaces:**
- Consumes: User-selected iconfont.cn search results.
- Produces: The 16 exact filenames listed in Global Constraints in both asset directories.

- [ ] **Step 1: Check iconfont.cn login and search in semantic groups**

Use `iconfont-downloader.checkLoginStatus`. If authenticated, search these Chinese keywords with a result limit of 10 per query: `概览 仪表盘`, `卡片`, `技能 文档`, `历史 会话`, `偏好 调节`, `设置`, `保存`, `恢复`, `刷新`, `文档`, `差异 对比`, `蒸馏 闪光`, `侧边栏`, `收藏`, `点赞`, `点踩`.

Expected: each search returns a Markdown-table-compatible result set. If login is required, stop and complete the skill's login flow before searching.

- [ ] **Step 2: Present candidates and wait for explicit selection**

Show the candidate name and author tables required by `iconfont-downloader`. Recommend a visually coherent linear subset, but do not download any candidate until the user selects it.

Expected: the user explicitly identifies one candidate for each of the 16 semantic names.

- [ ] **Step 3: Download selected SVGs into the Web asset directory**

Use `iconfont-downloader.download` or `downloadBatch` with output path `apps/web/public/icons`, renaming each file to its semantic name.

Expected: 16 successful downloads and no failed items.

- [ ] **Step 4: Copy the approved SVG files into the extension asset directory**

Use `Copy-Item -LiteralPath apps/web/public/icons/<name>.svg -Destination apps/extension/src/assets/icons/<name>.svg` for each approved filename.

Expected: both directories contain byte-identical copies of all 16 files.

- [ ] **Step 5: Write a failing asset-integrity test**

Create `apps/web/src/app/icon.test.ts`:

```ts
import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const names = [
  "dashboard", "cards", "skill", "session", "preferences", "settings",
  "save", "restore", "refresh", "document", "diff", "distill", "panel",
  "favorite", "like", "dislike",
] as const

describe("semantic icon assets", () => {
  it.each(names)("keeps %s identical in Web and extension", name => {
    const web = readFileSync(resolve(process.cwd(), `public/icons/${name}.svg`), "utf8")
    const extension = readFileSync(
      resolve(process.cwd(), `../extension/src/assets/icons/${name}.svg`),
      "utf8",
    )
    expect(web).toContain("<svg")
    expect(extension).toBe(web)
  })
})
```

- [ ] **Step 6: Run the asset test**

Run: `pnpm --filter @browser-distill/web test -- src/app/icon.test.ts`

Expected: PASS for all 16 assets. If an SVG contains hard-coded presentation colors, normalize it to `currentColor`-compatible monochrome artwork before rerunning.

- [ ] **Step 7: Commit the approved assets and integrity test**

```bash
git add apps/web/public/icons apps/extension/src/assets/icons apps/web/src/app/icon.test.ts
git commit -m "feat: add approved semantic icon assets"
```

### Task 2: Add the Web icon renderer and primary navigation icons

**Files:**
- Create: `apps/web/src/app/icon.tsx`
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/app/globals.css`
- Modify: `apps/web/src/app/branding.test.ts`

**Interfaces:**
- Consumes: `/icons/<IconName>.svg` from Task 1.
- Produces: `IconName` and `Icon({ name, size?, className? })` for all Web UI consumers.

- [ ] **Step 1: Extend the existing branding test with navigation semantics**

Add assertions that read `layout.tsx` and expect all six navigation tuples to include the semantic names `dashboard`, `cards`, `skill`, `session`, `preferences`, and `settings`, plus `<Icon` rendering.

Run: `pnpm --filter @browser-distill/web test -- src/app/branding.test.ts`

Expected: FAIL because navigation entries do not yet include icon names.

- [ ] **Step 2: Implement the typed Web renderer**

Create `apps/web/src/app/icon.tsx`:

```tsx
export type IconName =
  | "dashboard" | "cards" | "skill" | "session" | "preferences" | "settings"
  | "save" | "restore" | "refresh" | "document" | "diff" | "distill"
  | "panel" | "favorite" | "like" | "dislike"

export function Icon({ name, size = 16, className = "" }: {
  name: IconName
  size?: number
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={`ui-icon ${className}`.trim()}
      style={{ "--icon-url": `url(/icons/${name}.svg)`, "--icon-size": `${size}px` } as React.CSSProperties}
    />
  )
}
```

- [ ] **Step 3: Add icon names to navigation and render them**

Change each navigation tuple to `[href, label, iconName]`, import `Icon`, and render `<Icon name={iconName} size={18} />` before the label.

- [ ] **Step 4: Add shared Web icon CSS**

Add to `globals.css`:

```css
.ui-icon {
  width: var(--icon-size);
  height: var(--icon-size);
  flex: 0 0 auto;
  display: inline-block;
  background: currentColor;
  -webkit-mask: var(--icon-url) center / contain no-repeat;
  mask: var(--icon-url) center / contain no-repeat;
}
.icon-label { display: inline-flex; align-items: center; gap: 8px; }
.icon-only { min-width: 38px; min-height: 38px; padding: 0; display: inline-grid; place-items: center; }
```

- [ ] **Step 5: Run focused tests and typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/app/branding.test.ts src/app/icon.test.ts`

Expected: PASS.

Run: `pnpm --filter @browser-distill/web typecheck`

Expected: exit code 0.

- [ ] **Step 6: Commit the Web renderer and navigation**

```bash
git add apps/web/src/app/icon.tsx apps/web/src/app/layout.tsx apps/web/src/app/globals.css apps/web/src/app/branding.test.ts
git commit -m "feat: add icons to admin navigation"
```

### Task 3: Apply Web action icons without icon overload

**Files:**
- Modify: `apps/web/src/app/cards/card-explorer.tsx`
- Modify: `apps/web/src/app/cards/card-explorer.test.ts`
- Modify: `apps/web/src/app/skills/actions.tsx`
- Modify: `apps/web/src/app/knowledge-skills/preview.tsx`
- Modify: `apps/web/src/app/read-sessions/read-session-explorer.tsx`
- Modify: `apps/web/src/app/globals.css`

**Interfaces:**
- Consumes: `Icon` and `IconName` from Task 2.
- Produces: accessible icon-only feedback controls and icon-plus-text primary actions.

- [ ] **Step 1: Write failing card feedback markup tests**

Extend `card-explorer.test.ts` to read `card-explorer.tsx` and assert that favorite, like, and dislike buttons contain `aria-pressed`, dynamic Chinese `aria-label`, matching `title`, and `<Icon name="favorite|like|dislike" />`; assert the old visible button strings are absent from button bodies.

Run: `pnpm --filter @browser-distill/web test -- src/app/cards/card-explorer.test.ts`

Expected: FAIL on the new accessibility and icon assertions.

- [ ] **Step 2: Convert Web feedback buttons to icon-only controls**

Import `Icon`. For each feedback button, use this exact pattern, varying semantic name and labels:

```tsx
<button
  className={`icon-only ${card.favorite ? "active" : ""}`}
  aria-label={card.favorite ? "取消收藏" : "收藏"}
  title={card.favorite ? "取消收藏" : "收藏"}
  aria-pressed={card.favorite}
  onClick={() => feedback(card, { favorite: !card.favorite })}
>
  <Icon name="favorite" />
</button>
```

Use `aria-pressed={card.preference === "like"}` and `aria-pressed={card.preference === "dislike"}` for preference buttons.

- [ ] **Step 3: Add icons only to approved Web text actions**

Wrap existing button contents in `<span className="icon-label">` and add: `save` to “保存新版本”, `restore` to restore actions, and `refresh` to rerun actions. Do not iconize filters, headings, result tabs, or ordinary links.

- [ ] **Step 4: Run focused tests and typecheck**

Run: `pnpm --filter @browser-distill/web test -- src/app/cards/card-explorer.test.ts src/app/branding.test.ts src/app/icon.test.ts`

Expected: PASS.

Run: `pnpm --filter @browser-distill/web typecheck`

Expected: exit code 0.

- [ ] **Step 5: Commit the restrained Web action treatment**

```bash
git add apps/web/src/app/cards apps/web/src/app/skills/actions.tsx apps/web/src/app/knowledge-skills/preview.tsx apps/web/src/app/read-sessions/read-session-explorer.tsx apps/web/src/app/globals.css
git commit -m "feat: clarify admin actions with icons"
```

### Task 4: Add the extension renderer and apply approved icons

**Files:**
- Create: `apps/extension/src/icon.tsx`
- Create: `apps/extension/src/icon.test.ts`
- Modify: `apps/extension/src/assets.d.ts`
- Modify: `apps/extension/popup.tsx`
- Modify: `apps/extension/src/sidepanel.tsx`
- Modify: `apps/extension/options.tsx`
- Modify: `apps/extension/style.css`
- Modify: `apps/extension/src/sidepanel.css`
- Modify: `apps/extension/options.css`

**Interfaces:**
- Consumes: extension SVG copies from Task 1.
- Produces: extension-local `IconName` and `Icon` with the same public props as the Web renderer.

- [ ] **Step 1: Write the failing extension icon contract test**

Create `apps/extension/src/icon.test.ts` to read `popup.tsx`, `sidepanel.tsx`, and `options.tsx`; assert the approved semantic icon names, icon-only feedback `aria-pressed`, `aria-label`, and `title` attributes are present.

Run: `pnpm --filter @browser-distill/extension test -- src/icon.test.ts`

Expected: FAIL because the extension renderer and icon markup do not exist.

- [ ] **Step 2: Declare SVG URL imports and implement the extension renderer**

Add `declare module "url:*.svg" { const url: string; export default url }` to `assets.d.ts`. In `src/icon.tsx`, import all 16 assets with `url:./assets/icons/<name>.svg`, map them with `satisfies Record<IconName, string>`, and render the same masked `<span>` interface used by the Web component, with `--icon-url: url(${icons[name]})`.

- [ ] **Step 3: Apply extension icons**

Use icon plus text for: management/settings link, start distill, open side panel, Diff/document tabs, and open local settings. Make side-panel refresh icon-only with `aria-label="刷新当前域名"` and `title="刷新当前域名"`. Convert popup favorite, like, and dislike controls to the same icon-only, `aria-pressed` pattern specified in Task 3.

- [ ] **Step 4: Add extension icon CSS**

Add `.ui-icon`, `.icon-label`, and `.icon-only` rules equivalent to Task 2 in each relevant extension stylesheet. Keep the existing dark theme colors and ensure icon-only controls remain at least 38×38px.

- [ ] **Step 5: Run extension tests, typecheck, and build**

Run: `pnpm --filter @browser-distill/extension test -- src/icon.test.ts`

Expected: PASS.

Run: `pnpm --filter @browser-distill/extension typecheck`

Expected: exit code 0.

Run: `pnpm --filter @browser-distill/extension build`

Expected: exit code 0 and generated popup, side-panel, options, CSS, and SVG assets in `apps/extension/build/chrome-mv3-prod`.

- [ ] **Step 6: Commit the extension icon treatment**

```bash
git add apps/extension/src/icon.tsx apps/extension/src/icon.test.ts apps/extension/src/assets.d.ts apps/extension/popup.tsx apps/extension/src/sidepanel.tsx apps/extension/options.tsx apps/extension/style.css apps/extension/src/sidepanel.css apps/extension/options.css
git commit -m "feat: add semantic icons to extension UI"
```

### Task 5: Full verification and visual QA

**Files:**
- Modify only if verification reveals a scoped icon regression.

**Interfaces:**
- Consumes: completed Web and extension icon integrations.
- Produces: verified production builds and visually checked UI states.

- [ ] **Step 1: Run full Web verification**

Run: `pnpm --filter @browser-distill/web test`

Expected: all tests PASS.

Run: `pnpm --filter @browser-distill/web typecheck`

Expected: exit code 0.

Run: `pnpm --filter @browser-distill/web build`

Expected: exit code 0.

- [ ] **Step 2: Run full extension verification**

Run: `pnpm --filter @browser-distill/extension test`

Expected: all tests PASS.

Run: `pnpm --filter @browser-distill/extension typecheck`

Expected: exit code 0.

Run: `pnpm --filter @browser-distill/extension build`

Expected: exit code 0.

- [ ] **Step 3: Perform visual QA**

Use the in-app browser skill to inspect the admin overview, cards, knowledge skills, read sessions, preferences, and settings pages at desktop and narrow widths. Load the built extension in Chrome and inspect popup, side panel, and options UI.

Expected: navigation icons align at 18px; action icons align at 16px; text actions retain labels; favorite/like/dislike show no visible text; icon-only controls retain 38×38px hit areas; dark-theme contrast is clear; narrow layouts do not clip labels.

- [ ] **Step 4: Review the final diff for scope**

Run: `git diff --check`

Expected: no whitespace errors.

Run: `git status --short`

Expected: only intentional icon-system files are changed, while pre-existing unrelated user changes remain untouched.

- [ ] **Step 5: Commit any verification-only corrections**

If scoped corrections were necessary:

```bash
git add <only-the-icon-system-files-corrected-during-QA>
git commit -m "fix: polish semantic icon presentation"
```

If no corrections were necessary, do not create an empty commit.
