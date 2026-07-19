# Design System: Browser Distill Warm Workspace

## 1. Visual Theme & Atmosphere

Browser Distill feels like a focused research desk: warm paper in the management workspace, warm charcoal in the browser extension, and a restrained terracotta accent connecting both. Density is balanced at 5/10, variance is structured-asymmetric at 6/10, and motion is restrained at 4/10. Information hierarchy comes from spacing, dividers, typography, and pane structure rather than stacked decorative cards.

## 2. Color Palette & Roles

- **Paper Canvas** (`#F3EEE6`) — web application background.
- **Raised Paper** (`#FCF9F4`) — primary web workspace and elevated controls.
- **Warm Charcoal** (`#24201C`) — extension canvas and primary light-theme text.
- **Charcoal Surface** (`#2D2823`) — extension panels and raised dark surfaces.
- **Soft Ink** (`#625A52`) — secondary text on light surfaces.
- **Ash Text** (`#B9ADA1`) — secondary text on dark surfaces.
- **Hairline Clay** (`#DED4C8`) — light structural borders.
- **Dark Hairline** (`#4B423A`) — dark structural borders.
- **Terracotta** (`#C96F45`) — the only accent; primary actions, active navigation, focus rings, and live-state emphasis.
- **Success Moss** (`#4F755D`) and **Error Brick** (`#A55345`) — semantic feedback only, never decorative accents.

## 3. Typography Rules

- **Display and body:** Geist, with `Avenir Next`, `Segoe UI`, and sans-serif fallbacks. Use weight and contrast instead of oversized headings.
- **Metadata and code:** Geist Mono, with `Cascadia Code`, `SFMono-Regular`, and monospace fallbacks.
- Page titles use `clamp(1.75rem, 3vw, 2.75rem)` and tight tracking. Body copy remains at least `14px` with relaxed line height and a maximum readable line length of `65ch`.
- Dashboard numbers and timestamps use the mono stack.
- Serif fonts, Inter, emoji icons, and corrupted placeholder text are prohibited.

## 4. Component Styling

- **Buttons:** 10px radius, flat fills, no glow. Primary buttons use Terracotta and warm-white text. Active press uses `translateY(1px)`; focus uses a 3px translucent Terracotta ring.
- **Panels:** Use elevation only for the active workspace. Dense groups use top borders and whitespace instead of one card per datum.
- **Inputs:** Persistent label above, helper or count below, 10px radius, clearly visible focus and error states.
- **Navigation:** Web uses a fixed-width left rail with a compact brand block and grouped links. Extension uses a compact header and segmented controls.
- **Status:** Combine a shape or label with color so state is never color-only. Live states may use a subtle opacity pulse.
- **Loading:** Use layout-shaped skeleton bars. Empty and error states explain the next action inline.
- **Diff:** Additions use moss-tinted backgrounds; removals use brick-tinted backgrounds; unchanged content stays neutral and low contrast.

## 5. Layout Principles

- Web shell: `240px` navigation rail plus a fluid content workspace capped at `1440px`.
- Reading and management pages use asymmetric master-detail layouts; trees and lists occupy the narrower pane, documents and timelines occupy the wider pane.
- Avoid equal three-card rows. Summary metrics become a horizontal ruled strip or asymmetric grid.
- Below `900px`, the rail becomes a compact top navigation. Below `768px`, every multi-column workspace becomes one column with no horizontal page overflow.
- All touch targets are at least `44px`; dense desktop-only tree rows may be `36px` when keyboard accessible.

## 6. Motion & Interaction

- Use `cubic-bezier(.2,.8,.2,1)` for short transitions between `140ms` and `220ms`.
- Animate only `transform` and `opacity`. Lists may reveal with small staggered delays; no large entrance choreography.
- Live session indicators use a slow opacity pulse. Buttons and selectable rows use tactile translation, never scale-heavy bounce.
- Respect `prefers-reduced-motion` and disable non-essential animation.

## 7. Information Density

- Primary content first, metadata second, destructive or uncommon actions last.
- Each page has one title, one short description, and at most one primary action in its heading region.
- Use progressive disclosure for versions, raw payloads, references, and session details.
- Preserve generous page margins while tightening repeated list rows and toolbars.

## 8. Anti-Patterns

- No purple/blue neon, pure black, gradient text, outer glow, glassmorphism, or decorative gradients.
- No generic equal-card dashboard grids, excessive pills, nested cards, or oversized empty whitespace.
- No Inter, generic serif fonts, emoji icons, custom cursors, or fake marketing copy.
- No information hidden behind color alone, no horizontal mobile overflow, and no visible mojibake.
