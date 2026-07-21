# Pixel Malt Icon Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Generate one shared 512×512 fine pixel-art bottle icon with the original bottle curvature, existing palette, and a recognizable malt ear for the extension and web UI.

**Architecture:** Reuse the original bottle SVG geometry on a deterministic 96×96 logical raster with solid fills and a newly constructed outlined malt ear. Resize to 512×512 with nearest-neighbor sampling and continue writing byte-identical assets to both consumers.

**Tech Stack:** Node.js, Sharp, SVG, Vitest

## Global Constraints

- Preserve the existing warm colors and bottle/diagonal-label elements.
- Replace the leaf sprout with a centered malt stalk.
- Use a 96×96 logical grid and nearest-neighbor enlargement.
- Do not introduce gradients, antialiasing, or independent asset copies.
- Keep both output PNGs byte-identical at 512×512.

---

### Task 1: Define the pixel icon contract

**Files:**
- Modify: `apps/extension/src/icon.test.ts`
- Test: `apps/extension/src/icon.test.ts`

**Interfaces:**
- Produces: source-level assertions for logical size, nearest-neighbor scaling, palette, bottle, diagonal label, and malt marker.

- [ ] **Step 1: Write failing tests**

Require a 96×96 SVG using the original 512-unit bottle viewBox/path, `kernel: sharp.kernel.nearest`, `id="malt-stalk"`, the approved colors, no gradient definitions, and no `knowledge-sprout` identifier.

- [ ] **Step 2: Run focused tests and verify RED**

Run: `pnpm --filter @browser-distill/extension test -- src/icon.test.ts`

Expected: FAIL because the current script uses the rejected 32×32 simplified bottle geometry.

### Task 2: Implement and generate the icon

**Files:**
- Modify: `apps/extension/scripts/create-icon.mjs`
- Regenerate: `apps/extension/assets/icon.png`
- Regenerate: `apps/web/public/johnniewalker-icon.png`

**Interfaces:**
- Produces: deterministic 32×32 logical raster and byte-identical 512×512 PNG outputs.

- [ ] **Step 1: Implement the grid-aligned icon**

Restore the original rounded background, bottle/stopper path, cream outline, amber highlight, clipped diagonal label, and stripe. Build a centered outlined malt ear with a stem, pointed top, and alternating narrow kernels.

- [ ] **Step 2: Rasterize and resize with nearest-neighbor**

Render the SVG at 96×96, resize to 512×512 with `kernel: sharp.kernel.nearest`, disable enlargement smoothing, and write the same PNG buffer to both destinations.

- [ ] **Step 3: Run the generator and focused tests**

Run: `pnpm --filter @browser-distill/extension icon; pnpm --filter @browser-distill/extension test -- src/icon.test.ts`

Expected: generated files update and all icon tests pass.

### Task 3: Visual and full verification

**Files:**
- Inspect: `apps/extension/assets/icon.png`

**Interfaces:**
- Consumes: generated shared PNG.
- Produces: verified full-size and small-size icon assets.

- [ ] **Step 1: Render representative previews**

Inspect the 512×512 icon and nearest-neighbor 48×48, 32×32, and 16×16 previews for bottle, diagonal label, and malt recognizability.

- [ ] **Step 2: Run full extension verification**

Run:

```text
pnpm --filter @browser-distill/extension test
pnpm --filter @browser-distill/extension typecheck
git diff --check
```

Expected: all extension tests, typecheck, and whitespace validation pass.
