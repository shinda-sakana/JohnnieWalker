# Ant Design Semantic Icons Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the inconsistent iconfont.cn SVG set with one coherent Ant Design Icons `Outlined` component set in both the Next.js admin UI and Chrome extension.

**Architecture:** Both apps depend directly on the official `@ant-design/icons` React package and keep their existing typed `Icon` facade. Each facade maps the same 16 semantic names to the same `Outlined` components, so callers, sizing rules, accessibility attributes, and business behavior remain unchanged while duplicated local SVG assets and mask URLs are removed.

**Tech Stack:** React 18, TypeScript, Next.js App Router, Plasmo, `@ant-design/icons`, Vitest, pnpm.

## Global Constraints

- Use only Ant Design Icons `Outlined` components.
- Keep the existing 16 semantic names and the approved mapping from the design spec.
- Keep 16px icons by default and 18px icons in Web primary navigation.
- Keep icon plus visible text for navigation and primary actions.
- Keep favorite, like, dislike, and side-panel refresh icon-only with their existing Chinese `aria-label`, `title`, and `aria-pressed` behavior.
- Keep icon-only targets at least 38×38px.
- Do not change APIs, data structures, copy, navigation, or business behavior.
- Remove the obsolete local semantic SVG assets and SVG URL module declaration.

---

### Task 1: Add the official dependency and define the shared semantic contract

**Files:**
- Modify: `apps/web/package.json`
- Modify: `apps/extension/package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `apps/web/src/app/icon.test.ts`
- Modify: `apps/extension/src/icon.test.ts`

**Interfaces:**
- Consumes: existing `IconName` union and 16 approved semantic names.
- Produces: both packages can import named components from `@ant-design/icons`; tests define the exact component mapping contract.

- [ ] **Step 1: Replace the asset-integrity test with a failing Ant Design mapping test**

Update `apps/web/src/app/icon.test.ts` to read `semantic-icon.tsx` and assert these exact pairs:

```ts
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

it.each(Object.entries(mapping))("maps %s to %s", (name, component) => {
  expect(source).toContain(`${name}: ${component}`)
})
```

Add equivalent assertions to `apps/extension/src/icon.test.ts`, plus assertions that neither renderer contains `url:` imports or `--icon-url`.

- [ ] **Step 2: Run the mapping tests and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/app/icon.test.ts`

Expected: FAIL because `semantic-icon.tsx` still renders SVG mask URLs.

Run: `pnpm --filter @browser-distill/extension test -- src/icon.test.ts`

Expected: FAIL because `src/icon.tsx` still imports local SVG URLs.

- [ ] **Step 3: Install the official component library in both apps**

Run:

```powershell
pnpm --filter @browser-distill/web add @ant-design/icons
pnpm --filter @browser-distill/extension add @ant-design/icons
```

Expected: both package manifests list the same resolved `@ant-design/icons` version and `pnpm-lock.yaml` is updated.

- [ ] **Step 4: Verify dependency resolution**

Run: `pnpm --filter @browser-distill/web exec node -e "console.log(require('@ant-design/icons/package.json').version)"`

Run: `pnpm --filter @browser-distill/extension exec node -e "console.log(require('@ant-design/icons/package.json').version)"`

Expected: both commands print the same non-empty version.

- [ ] **Step 5: Commit the dependency and RED contract tests**

```powershell
git add apps/web/package.json apps/extension/package.json pnpm-lock.yaml apps/web/src/app/icon.test.ts apps/extension/src/icon.test.ts
git commit -m "test: define Ant Design icon mapping"
```

### Task 2: Replace both local SVG renderers with Ant Design components

**Files:**
- Modify: `apps/web/src/app/semantic-icon.tsx`
- Modify: `apps/extension/src/icon.tsx`
- Modify: `apps/web/src/app/globals.css`
- Modify: `apps/extension/style.css`
- Modify: `apps/extension/src/sidepanel.css`
- Modify: `apps/extension/options.css`
- Modify: `apps/extension/src/assets.d.ts`
- Delete: `apps/web/public/icons/*.svg`
- Delete: `apps/extension/src/assets/icons/*.svg`

**Interfaces:**
- Consumes: `Icon({ name: IconName, size?: number, className?: string })` calls already used throughout both apps.
- Produces: the same public `Icon` and `IconName` interface backed by Ant Design `Outlined` components.

- [ ] **Step 1: Implement the Web renderer**

Replace the mask implementation in `apps/web/src/app/semantic-icon.tsx` with named imports, the existing `IconName` union, and this renderer shape:

```tsx
const icons = {
  dashboard: DashboardOutlined,
  cards: AppstoreOutlined,
  skill: ReadOutlined,
  session: HistoryOutlined,
  preferences: SlidersOutlined,
  settings: SettingOutlined,
  save: SaveOutlined,
  restore: RollbackOutlined,
  refresh: ReloadOutlined,
  document: FileTextOutlined,
  diff: DiffOutlined,
  distill: ExperimentOutlined,
  panel: LayoutOutlined,
  favorite: StarOutlined,
  like: LikeOutlined,
  dislike: DislikeOutlined,
} satisfies Record<IconName, typeof DashboardOutlined>

export function Icon({ name, size = 16, className = "" }: IconProps) {
  const Glyph = icons[name]
  return (
    <Glyph
      aria-hidden="true"
      className={`ui-icon ${className}`.trim()}
      style={{ fontSize: size }}
    />
  )
}
```

- [ ] **Step 2: Implement the extension renderer with the identical mapping**

Use the same named imports, `IconName`, mapping, props, and render shape in `apps/extension/src/icon.tsx`. Do not import any `url:*.svg` modules.

- [ ] **Step 3: Replace SVG-mask CSS with component sizing CSS**

In all four relevant stylesheets, replace the `.ui-icon` mask declarations with:

```css
.ui-icon {
  flex: 0 0 auto;
  color: currentColor;
  line-height: 1;
}

.ui-icon > svg {
  display: block;
}
```

Keep `.icon-label` and `.icon-only` unchanged.

- [ ] **Step 4: Remove obsolete SVG assets and URL declaration**

Delete all 32 semantic SVG copies from `apps/web/public/icons` and `apps/extension/src/assets/icons`. Remove only the `declare module "url:*.svg"` block from `apps/extension/src/assets.d.ts`; retain the PNG declaration.

- [ ] **Step 5: Run focused tests and typechecks to verify GREEN**

Run: `pnpm --filter @browser-distill/web test -- src/app/icon.test.ts src/app/branding.test.ts src/app/cards/card-explorer.test.ts`

Run: `pnpm --filter @browser-distill/extension test -- src/icon.test.ts`

Run: `pnpm --filter @browser-distill/web typecheck`

Run: `pnpm --filter @browser-distill/extension typecheck`

Expected: all commands exit 0.

- [ ] **Step 6: Commit the renderer migration**

```powershell
git add apps/web apps/extension
git commit -m "feat: use Ant Design semantic icons"
```

### Task 3: Full regression verification and delivery

**Files:**
- Modify only if verification exposes a scoped regression.

**Interfaces:**
- Consumes: completed Ant Design-backed renderers and existing UI call sites.
- Produces: verified Web and extension production artifacts without local semantic SVGs.

- [ ] **Step 1: Run the full Web verification suite**

Run: `pnpm --filter @browser-distill/web test`

Expected: all tests PASS.

Run: `pnpm --filter @browser-distill/web typecheck`

Expected: exit code 0.

Run: `pnpm --filter @browser-distill/web build`

Expected: exit code 0 with no accidental `/icon` metadata route.

- [ ] **Step 2: Run the full extension verification suite**

Run: `pnpm --filter @browser-distill/extension test`

Expected: all tests PASS.

Run: `pnpm --filter @browser-distill/extension typecheck`

Expected: exit code 0.

Run: `pnpm --filter @browser-distill/extension build`

Expected: exit code 0 and no semantic SVG files copied into the build.

- [ ] **Step 3: Inspect dependency and asset scope**

Run: `rg --files apps/web/public/icons apps/extension/src/assets/icons`

Expected: both paths are absent or contain no files.

Run: `rg "url:.*\\.svg|--icon-url|mask:" apps/web/src/app apps/extension`

Expected: no matches belonging to the semantic icon system.

- [ ] **Step 4: Review and commit verification corrections**

Run: `git diff --check`

Run: `git status --short`

Expected: only intentional Ant Design migration files are changed. If scoped corrections were needed, commit them with `git commit -m "fix: polish Ant Design icon integration"`; otherwise do not create an empty commit.
