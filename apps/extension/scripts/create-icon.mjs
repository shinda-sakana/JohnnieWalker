import { mkdir, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

await mkdir(new URL("../assets/", import.meta.url), { recursive: true })
await mkdir(new URL("../../web/public/", import.meta.url), { recursive: true })
const svg = `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="background" x1="0" y1="0" x2="1" y2="1">
      <stop stop-color="#332a23"/>
      <stop offset="1" stop-color="#24201c"/>
    </linearGradient>
    <linearGradient id="amber" x1="0" y1="0" x2="0.9" y2="1">
      <stop stop-color="#e49a4f"/>
      <stop offset="0.52" stop-color="#c96f45"/>
      <stop offset="1" stop-color="#833b25"/>
    </linearGradient>
    <clipPath id="bottle-clip">
      <path d="M197 78h118v73c0 20 10 36 29 48l38 24c17 11 27 30 27 50v151c0 24-19 43-43 43H146c-24 0-43-19-43-43V273c0-20 10-39 27-50l38-24c19-12 29-28 29-48z"/>
    </clipPath>
  </defs>
  <rect width="512" height="512" rx="112" fill="url(#background)"/>
  <g id="bottle">
    <path d="M197 78h118v73c0 20 10 36 29 48l38 24c17 11 27 30 27 50v151c0 24-19 43-43 43H146c-24 0-43-19-43-43V273c0-20 10-39 27-50l38-24c19-12 29-28 29-48z" fill="url(#amber)" stroke="#f3e9dd" stroke-width="12" stroke-linejoin="round"/>
    <rect x="185" y="61" width="142" height="62" rx="17" fill="#c96f45" stroke="#f3e9dd" stroke-width="12"/>
    <path d="M216 148v10c0 32-16 57-47 76l-15 9" fill="none" stroke="#f2ad70" stroke-width="15" stroke-linecap="round" opacity=".62"/>
  </g>
  <g id="diagonal-label" clip-path="url(#bottle-clip)">
    <path d="M76 251l350-106 27 89-350 106z" fill="#f3e9dd" stroke="#24201c" stroke-width="11"/>
    <path d="M94 280l342-103" stroke="#c96f45" stroke-width="13" stroke-linecap="round"/>
  </g>
  <g id="knowledge-sprout" fill="#f3e9dd" stroke="#24201c" stroke-width="13" stroke-linecap="round" stroke-linejoin="round">
    <path d="M256 425v-76" fill="none"/>
    <path d="M252 374c-53 1-87-25-94-76 54-2 88 23 94 76z"/>
    <path d="M260 374c53 1 87-25 94-76-54-2-88 23-94 76z"/>
  </g>
</svg>`
const png = await sharp(Buffer.from(svg)).png().toBuffer()
await Promise.all([
  writeFile(fileURLToPath(new URL("../assets/icon.png", import.meta.url)), png),
  writeFile(
    fileURLToPath(new URL("../../web/public/johnniewalker-icon.png", import.meta.url)),
    png,
  ),
])
