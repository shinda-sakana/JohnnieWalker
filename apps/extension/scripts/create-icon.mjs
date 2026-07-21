import { mkdir, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

await mkdir(new URL("../assets/", import.meta.url), { recursive: true })
await mkdir(new URL("../../web/public/", import.meta.url), { recursive: true })

const svg = `<svg width="96" height="96" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">
  <defs>
    <clipPath id="bottle-clip">
      <path d="M197 78h118v73c0 20 10 36 29 48l38 24c17 11 27 30 27 50v151c0 24-19 43-43 43H146c-24 0-43-19-43-43V273c0-20 10-39 27-50l38-24c19-12 29-28 29-48z"/>
    </clipPath>
  </defs>
  <rect id="background" width="512" height="512" rx="112" fill="#24201c"/>
  <g id="bottle">
    <path d="M197 78h118v73c0 20 10 36 29 48l38 24c17 11 27 30 27 50v151c0 24-19 43-43 43H146c-24 0-43-19-43-43V273c0-20 10-39 27-50l38-24c19-12 29-28 29-48z" fill="#c96f45" stroke="#f3e9dd" stroke-width="12" stroke-linejoin="round"/>
    <rect x="185" y="61" width="142" height="62" rx="17" fill="#c96f45" stroke="#f3e9dd" stroke-width="12"/>
    <path d="M216 148v10c0 32-16 57-47 76l-15 9" fill="none" stroke="#e49a4f" stroke-width="15" stroke-linecap="round"/>
  </g>
  <g id="diagonal-label" clip-path="url(#bottle-clip)">
    <path id="main-label" d="M76 251l350-106 27 89-350 106z" fill="#c94a3f" stroke="#24201c" stroke-width="11"/>
    <path id="label-stripe" d="M94 280l342-103" fill="none" stroke="#f3e9dd" stroke-width="13" stroke-linecap="round"/>
  </g>
  <g id="malt-stalk" fill="#e49a4f">
    <path id="curved-stalk" d="M270 446c0-39-7-78-24-113" fill="none" stroke="#e49a4f" stroke-width="8" stroke-linecap="round"/>
    <path d="M260 399c-16 0-27-7-34-20 15 0 27 5 35 14z"/>
    <path d="M263 397c17-8 30-19 38-32 0 16-11 29-36 39z"/>
    <path d="M254 381c-15 0-26-7-32-18 14 0 25 4 34 12z"/>
    <path d="M258 379c16-8 28-18 35-30 0 15-10 27-33 37z"/>
    <path d="M248 363c-14 0-24-6-30-17 13 0 24 4 32 11z"/>
    <path d="M253 361c15-7 26-16 32-27 0 14-9 25-30 34z"/>
    <path d="M242 346c-12 0-22-5-27-14 12 0 21 3 29 9z"/>
    <path d="M247 344c13-6 23-14 29-23 0 12-8 22-27 30z"/>
    <path d="M237 330c-10 0-18-4-23-12 10 0 18 3 25 8z"/>
    <path d="M242 329c12-6 20-12 25-20 0 10-7 19-23 26z"/>
    <g id="barley-awns" fill="none" stroke="#e49a4f" stroke-width="5" stroke-linecap="round">
      <path d="M240 325l-23-27"/>
      <path d="M243 324l-9-32"/>
      <path d="M246 326l6-29"/>
    </g>
  </g>
</svg>`

const palette = [
  [0x24, 0x20, 0x1c],
  [0xc9, 0x4a, 0x3f],
  [0xc9, 0x6f, 0x45],
  [0xe4, 0x9a, 0x4f],
  [0xf3, 0xe9, 0xdd],
]
const { data, info } = await sharp(Buffer.from(svg))
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true })
for (let offset = 0; offset < data.length; offset += info.channels) {
  if (data[offset + 3] < 128) {
    data.fill(0, offset, offset + info.channels)
    continue
  }
  const nearest = palette.reduce((best, color) => {
    const distance = color.reduce(
      (sum, channel, index) => sum + (data[offset + index] - channel) ** 2,
      0,
    )
    return distance < best.distance ? { color, distance } : best
  }, { color: palette[0], distance: Number.POSITIVE_INFINITY })
  data[offset] = nearest.color[0]
  data[offset + 1] = nearest.color[1]
  data[offset + 2] = nearest.color[2]
  data[offset + 3] = 255
}
const logical = await sharp(data, {
  raw: { width: info.width, height: info.height, channels: info.channels },
})
  .png()
  .toBuffer()
const png = await sharp(logical)
  .resize(512, 512, { kernel: sharp.kernel.nearest })
  .png()
  .toBuffer()

await Promise.all([
  writeFile(fileURLToPath(new URL("../assets/icon.png", import.meta.url)), png),
  writeFile(
    fileURLToPath(new URL("../../web/public/johnniewalker-icon.png", import.meta.url)),
    png,
  ),
])
