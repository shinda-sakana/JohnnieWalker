# Pixel malt icon design

## Goal

Replace the shared extension and management UI icon with a crisp 16-bit-style pixel icon while preserving the existing palette, bottle, diagonal label, and dark rounded-square background. Replace the leaf sprout inside the bottle with a malt symbol.

## Pixel construction

The icon is authored on a 96 by 96 logical pixel grid and enlarged to 512 by 512 with nearest-neighbor sampling. Every visible edge aligns to the logical grid. The generated PNG has no antialiased or interpolated edge pixels.

The composition follows the original smooth icon's bottle silhouette rather than redesigning it: a narrow neck, naturally widening shoulders, near-vertical body walls, and modestly rounded bottom corners. Curves become fine stepped contours at 96-pixel resolution. Highlights and shadows use solid pixel clusters instead of gradients or transparency.

## Preserved palette and elements

The icon uses only the established warm palette:

- near-black brown `#24201c` for the background and internal outlines;
- amber-orange `#c96f45` for the bottle and label accent;
- warm cream `#f3e9dd` for the bottle outline, label, and malt;
- the existing lighter amber `#e49a4f` may be used as a solid bottle highlight.

The rounded-square background, bottle, stopper, diagonal cream label, and orange label stripe remain recognizable at 16, 32, and 48 CSS pixels.

## Malt symbol

The former two-leaf sprout is removed. Its replacement is a complete warm-cream malt ear with a one-logical-pixel dark outline. The stalk begins slightly right of the bottle center and moves progressively left as it rises, forming a smooth stepped pixel curve; the pointed ear follows that curve toward the upper left. Eight narrow kernels alternate along the curved stalk. Kernels on the outer right side are slightly longer and more open, while kernels on the inner left side remain shorter and closer to the stalk. The symbol remains inside the lower bottle body with visible amber space separating it from the diagonal label and bottle outline.

## Asset pipeline

`apps/extension/scripts/create-icon.mjs` remains the single source of truth. It produces a 96-pixel logical-grid raster, scales it without smoothing, and writes byte-identical 512 by 512 PNG files to:

- `apps/extension/assets/icon.png`;
- `apps/web/public/johnniewalker-icon.png`.

No AI-generated raster or independent hand-edited copy is introduced because the project already has a deterministic code-native icon pipeline.

## Tests

Automated coverage verifies the 96-to-512 nearest-neighbor construction, exact palette, original bottle and diagonal-label cues, malt identifier, absence of the old sprout identifier, 512 by 512 PNG metadata, and byte equality between extension and web assets. Visual inspection verifies the original bottle curvature and malt recognizability at full size and representative small sizes.
