# Pixel malt icon design

## Goal

Replace the shared extension and management UI icon with a crisp 16-bit-style pixel icon while preserving the existing palette, bottle, diagonal label, and dark rounded-square background. Replace the leaf sprout inside the bottle with a malt symbol.

## Pixel construction

The icon is authored on a 32 by 32 logical pixel grid and enlarged to 512 by 512 with nearest-neighbor sampling. Every visible edge aligns to the logical grid. The generated PNG has no antialiased or interpolated edge pixels.

The composition retains the current compact, wide-shouldered bottle silhouette. Curves become deliberate stepped contours rather than smooth vector curves. Highlights and shadows use solid pixel clusters instead of gradients or transparency.

## Preserved palette and elements

The icon uses only the established warm palette:

- near-black brown `#24201c` for the background and internal outlines;
- amber-orange `#c96f45` for the bottle and label accent;
- warm cream `#f3e9dd` for the bottle outline, label, and malt;
- the existing lighter amber `#e49a4f` may be used as a solid bottle highlight.

The rounded-square background, bottle, stopper, diagonal cream label, and orange label stripe remain recognizable at 16, 32, and 48 CSS pixels.

## Malt symbol

The former two-leaf sprout is removed. Its replacement is a centered warm-cream malt stalk with a dark pixel outline: one vertical stem, alternating grain kernels on both sides, and a small top shoot. The symbol remains inside the lower bottle body and does not overlap the diagonal label.

## Asset pipeline

`apps/extension/scripts/create-icon.mjs` remains the single source of truth. It produces a logical-grid raster, scales it without smoothing, and writes byte-identical 512 by 512 PNG files to:

- `apps/extension/assets/icon.png`;
- `apps/web/public/johnniewalker-icon.png`.

No AI-generated raster or independent hand-edited copy is introduced because the project already has a deterministic code-native icon pipeline.

## Tests

Automated coverage verifies the 32-to-512 nearest-neighbor construction, exact palette, bottle and diagonal-label cues, malt identifier, absence of the old sprout identifier, 512 by 512 PNG metadata, and byte equality between extension and web assets. Visual inspection verifies recognizability at full size and representative small sizes.
