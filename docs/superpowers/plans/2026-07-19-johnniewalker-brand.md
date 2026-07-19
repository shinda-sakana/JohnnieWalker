# JohnnieWalker Brand Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace user-visible `Browser Distill` branding across the extension, management UI, README, and design guide with `JohnnieWalker`, and ship an original whisky-inspired icon that matches the existing warm dark palette.

**Architecture:** Keep the rename strictly in the presentation layer: extension display metadata and rendered brand labels change, while package names, runtime messages, APIs, symbols, and `distill` implementation identifiers remain stable. Maintain the icon through the existing Sharp-based generator so the committed PNG can be reproduced and validated.

**Tech Stack:** React 18, Plasmo, TypeScript, Vitest, Sharp, PNG assets

## Global Constraints

- Preserve every existing functional label, button, status, placeholder, and error message.
- Preserve internal `@browser-distill/*`, `distill`, runtime message, Symbol, storage, repository, and directory identifiers.
- Use `JohnnieWalker` only for the user-visible product name.
- Preserve existing `distill` and “蒸馏” functional terminology in UI copy and documentation.
- Use warm black `#24201c`, terracotta orange `#c96f45`, cream `#f3e9dd`, and an optional orange-to-brown amber gradient.
- The icon must be an original bottle-shaped badge with a diagonal label and a two-leaf sprout cue; it must not contain a book or copy a specific bottle, walking-gentleman mark, label typeface, or brand wording.

---

### Task 1: User-visible brand name

**Files:**
- Create: `apps/extension/src/branding.test.ts`
- Modify: `apps/extension/package.json`
- Modify: `apps/extension/popup.tsx`
- Modify: `apps/extension/options.tsx`

**Interfaces:**
- Consumes: Extension source files and Plasmo package metadata.
- Produces: `JohnnieWalker` in every existing user-visible brand-name location without changing internal identifiers.

- [ ] **Step 1: Write the failing branding test**

```ts
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const root = resolve(import.meta.dirname, "..")
const read = (path: string) => readFileSync(resolve(root, path), "utf8")

describe("extension branding", () => {
  it("uses JohnnieWalker for every user-visible product name", () => {
    const packageJson = JSON.parse(read("package.json"))
    expect(packageJson.displayName).toBe("JohnnieWalker")
    expect(read("popup.tsx")).toContain("<b>JohnnieWalker</b>")
    expect(read("options.tsx")).toContain(
      '<span className="eyebrow">JohnnieWalker</span>',
    )
  })

  it("keeps internal package naming stable", () => {
    const packageJson = JSON.parse(read("package.json"))
    expect(packageJson.name).toBe("@browser-distill/extension")
  })
})
```

- [ ] **Step 2: Run the test and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/branding.test.ts`

Expected: the first test fails because metadata and UI still contain `Browser Distill`; the internal-name test passes.

- [ ] **Step 3: Apply the minimal presentation-layer rename**

Set `displayName` in `apps/extension/package.json` to `JohnnieWalker`. Replace only the two literal rendered brand labels in `apps/extension/popup.tsx` and `apps/extension/options.tsx`. Do not change `description` or any `distill` identifier.

- [ ] **Step 4: Run the branding test and verify GREEN**

Run: `pnpm --filter @browser-distill/extension test -- src/branding.test.ts`

Expected: 2 tests pass.

- [ ] **Step 5: Commit the branding rename**

```bash
git add apps/extension/package.json apps/extension/popup.tsx apps/extension/options.tsx apps/extension/src/branding.test.ts
git commit -m "feat: rename extension to JohnnieWalker"
```

### Task 2: Reproducible whisky-inspired extension icon

**Files:**
- Create: `apps/extension/src/icon.test.ts`
- Modify: `apps/extension/scripts/create-icon.mjs`
- Modify: `apps/extension/assets/icon.png`

**Interfaces:**
- Consumes: Existing `pnpm --filter @browser-distill/extension icon` script and Sharp.
- Produces: A deterministic 512×512 RGBA PNG with the approved bottle badge, diagonal label, two-leaf sprout cue, and warm palette.

- [ ] **Step 1: Write the failing icon contract test**

```ts
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import sharp from "sharp"
import { describe, expect, it } from "vitest"

describe("extension icon", () => {
  it("uses the approved warm palette and icon construction cues", async () => {
    const root = resolve(import.meta.dirname, "..")
    const script = await readFile(resolve(root, "scripts/create-icon.mjs"), "utf8")
    expect(script).toContain("#24201c")
    expect(script).toContain("#c96f45")
    expect(script).toContain("#f3e9dd")
    expect(script).toContain('id="bottle"')
    expect(script).toContain('id="diagonal-label"')
    expect(script).toContain('id="knowledge-sprout"')
    expect(script).not.toContain('id="open-book"')

    const metadata = await sharp(resolve(root, "assets/icon.png")).metadata()
    expect(metadata).toMatchObject({ width: 512, height: 512, format: "png" })
  })
})
```

- [ ] **Step 2: Run the test and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/icon.test.ts`

Expected: the test fails because the old blue funnel generator lacks the warm palette and approved construction IDs.

- [ ] **Step 3: Generate the visual source and implement a deterministic final SVG**

Use the built-in image generation tool for a single `logo-brand` direction study with this prompt:

```text
Use case: logo-brand
Asset type: browser extension icon direction study
Primary request: an original whisky-inspired bottle-shaped badge for a browser reading and knowledge tool named JohnnieWalker
Subject: simplified amber bottle silhouette, cream diagonal label, upward-growing two-leaf sprout integrated in the lower bottle
Style/medium: bold geometric vector-friendly icon, thick shapes, premium retro character
Composition/framing: centered square icon with generous padding, readable at 16–32 px
Color palette: warm black #24201c, terracotta #c96f45, cream #f3e9dd, amber orange-to-brown gradient
Constraints: no text; no book or page shapes; original generic bottle shape; no walking gentleman; no copied label typography or trade dress
Avoid: photorealism, glass reflections, thin detail, watermark, blue
```

Inspect the direction study, then encode the approved structure as SVG in `create-icon.mjs`, using explicit groups with `id="bottle"`, `id="diagonal-label"`, and `id="knowledge-sprout"`. Render it to `assets/icon.png` with the existing Sharp command.

- [ ] **Step 4: Generate the PNG and verify GREEN**

Run: `pnpm --filter @browser-distill/extension icon`

Run: `pnpm --filter @browser-distill/extension test -- src/icon.test.ts`

Expected: the icon command exits 0 and the icon contract test passes.

- [ ] **Step 5: Visually inspect full-size and toolbar-size renders**

Use the local image viewer on `apps/extension/assets/icon.png`. Then create a temporary 32×32 render with Sharp for inspection; confirm the bottle silhouette, diagonal label, stem, and two leaves remain distinguishable and that no book, text, or copied brand mark appears.

- [ ] **Step 6: Commit the icon**

```bash
git add apps/extension/scripts/create-icon.mjs apps/extension/assets/icon.png apps/extension/src/icon.test.ts
git commit -m "feat: add JohnnieWalker extension icon"
```

### Task 3: Extension regression and production artifact verification

**Files:**
- Verify: `apps/extension/build/chrome-mv3-prod/manifest.json`
- Verify: all files modified in Tasks 1–2

**Interfaces:**
- Consumes: Completed branding and icon tasks.
- Produces: A verified Chrome MV3 extension build containing the new display name and icon.

- [ ] **Step 1: Run the full extension test suite**

Run: `pnpm --filter @browser-distill/extension test`

Expected: all test files and tests pass with zero failures.

- [ ] **Step 2: Run static type checking**

Run: `pnpm --filter @browser-distill/extension typecheck`

Expected: exit 0 with no TypeScript errors.

- [ ] **Step 3: Build the production extension**

Run: `pnpm --filter @browser-distill/extension build`

Expected: Plasmo exits 0 and writes `apps/extension/build/chrome-mv3-prod`.

- [ ] **Step 4: Inspect the production manifest**

Confirm `apps/extension/build/chrome-mv3-prod/manifest.json` has `"name": "JohnnieWalker"` and icon entries resolve to files included in the build directory.

- [ ] **Step 5: Audit the final diff against scope**

Run: `git diff --check`

Run: `rg -n "Browser Distill" apps/extension --glob '!build/**'`

Expected: no whitespace errors; any remaining `browser-distill` occurrences are internal identifiers allowed by the design, and no user-visible `Browser Distill` remains.

- [ ] **Step 6: Commit any verification-only adjustments if needed**

If verification required a source correction, stage only that correction and commit it with a narrowly scoped message. Do not commit generated build output unless the repository already tracks it.

### Task 4: Management UI and project-document branding

**Files:**
- Create: `apps/web/src/app/branding.test.ts`
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `README.md`
- Modify: `DESIGN.md`

**Interfaces:**
- Consumes: Existing Next.js root layout metadata and navigation markup, plus the repository README and design guide.
- Produces: `JohnnieWalker` in the management UI's title, visible brand, home aria-label, and the product-name portions of README/DESIGN, without changing technical identifiers.

- [ ] **Step 1: Write the failing management-branding test**

```ts
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const webRoot = resolve(import.meta.dirname, "../..")
const repoRoot = resolve(webRoot, "../..")
const readWeb = (path: string) => readFileSync(resolve(webRoot, path), "utf8")
const readRepo = (path: string) => readFileSync(resolve(repoRoot, path), "utf8")

describe("management branding", () => {
  it("uses JohnnieWalker in user-visible management UI brand locations", () => {
    const layout = readWeb("src/app/layout.tsx")
    expect(layout).toContain('title: "JohnnieWalker"')
    expect(layout).toContain('aria-label="JohnnieWalker 首页"')
    expect(layout).toContain("<strong>JohnnieWalker</strong>")
  })

  it("uses JohnnieWalker as the product name in project documentation", () => {
    expect(readRepo("README.md")).toMatch(/^# JohnnieWalker\n\nJohnnieWalker /)
    expect(readRepo("DESIGN.md")).toContain(
      "# Design System: JohnnieWalker Warm Workspace",
    )
    expect(readRepo("DESIGN.md")).toContain("JohnnieWalker feels like")
  })

  it("keeps internal package and database identifiers stable", () => {
    expect(readRepo("package.json")).toContain('"name": "browser-distill"')
    expect(readRepo("README.md")).toContain("@browser-distill/extension")
    expect(readRepo("README.md")).toContain("browser-distill.db")
  })
})
```

- [ ] **Step 2: Run the focused test and verify RED**

Run: `pnpm --filter @browser-distill/web test -- src/app/branding.test.ts`

Expected: the first two tests fail on the old `Browser Distill` product name, while the internal-identifier test passes.

- [ ] **Step 3: Apply the minimal presentation and documentation rename**

In `apps/web/src/app/layout.tsx`, replace only the metadata title, home aria-label, and rendered `<strong>` product name. In `README.md`, replace the H1 and the product name at the beginning of the first paragraph. In `DESIGN.md`, replace the H1 product name and the product name beginning the opening description. Preserve every other functional phrase and technical identifier.

- [ ] **Step 4: Run the focused test and verify GREEN**

Run: `pnpm --filter @browser-distill/web test -- src/app/branding.test.ts`

Expected: 3 tests pass.

- [ ] **Step 5: Run Web regression verification**

Run: `pnpm --filter @browser-distill/web test`

Run: `pnpm --filter @browser-distill/web typecheck`

Run: `pnpm --filter @browser-distill/web build`

Expected: all commands exit 0.

### Task 5: Shared brand avatar in extension and management UI

**Files:**
- Modify: `apps/extension/src/icon.test.ts`
- Modify: `apps/extension/scripts/create-icon.mjs`
- Modify: `apps/extension/popup.tsx`
- Modify: `apps/extension/style.css`
- Create: `apps/extension/src/assets.d.ts`
- Modify: `apps/web/src/app/branding.test.ts`
- Modify: `apps/web/src/app/layout.tsx`
- Modify: `apps/web/src/app/globals.css`
- Create: `apps/web/public/johnniewalker-icon.png`

**Interfaces:**
- Consumes: The deterministic SVG buffer produced by `apps/extension/scripts/create-icon.mjs`.
- Produces: Byte-identical extension and Web PNG assets, rendered at 34×34 and 38×38 in the two brand areas.

- [ ] **Step 1: Extend tests for the shared avatar contract**

In the extension icon test, require `apps/web/public/johnniewalker-icon.png` to exist and equal `apps/extension/assets/icon.png` byte-for-byte. Require `popup.tsx` to import the icon with Plasmo's `url:` asset scheme, render `<img className="brand-mark" src={iconUrl} alt="" />`, and no longer render the literal `B` avatar. In the Web branding test, require `layout.tsx` to render `<img className="brand-mark" src="/johnniewalker-icon.png" alt="" />` and no longer contain the old span avatar.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/icon.test.ts`

Run: `pnpm --filter @browser-distill/web test -- src/app/branding.test.ts`

Expected: tests fail because the shared Web asset and image elements do not exist.

- [ ] **Step 3: Make the icon generator the single source**

Update `create-icon.mjs` to render the SVG once with `sharp(...).png().toBuffer()`, create both destination directories, and write the same buffer to `apps/extension/assets/icon.png` and `apps/web/public/johnniewalker-icon.png` with `writeFile`.

- [ ] **Step 4: Replace both letter avatars**

Declare `url:*.png` modules as string URLs in `apps/extension/src/assets.d.ts`. Import the extension icon using `import iconUrl from "url:./assets/icon.png"`, replace the popup span with the decorative image, and change `.brand-mark` CSS to use `display: block`, `object-fit: cover`, and the existing dimensions without the old text/background typography. Replace the Web span with the `/johnniewalker-icon.png` image and apply the same image-specific CSS at 38×38.

- [ ] **Step 5: Generate assets and verify GREEN**

Run: `pnpm --filter @browser-distill/extension icon`

Run both focused tests again. Expected: all avatar contract tests pass.

- [ ] **Step 6: Run extension and Web regression verification**

Run extension and Web tests, typechecks, and production builds. Confirm the extension popup bundle includes the icon and the Web build serves `/johnniewalker-icon.png`.
