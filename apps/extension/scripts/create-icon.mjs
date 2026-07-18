import { mkdir } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

await mkdir(new URL("../assets/", import.meta.url), { recursive: true })
const svg = `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#172554"/><stop offset="1" stop-color="#0b1020"/></linearGradient></defs>
  <rect width="512" height="512" rx="112" fill="url(#g)"/>
  <path d="M112 126h288L294 264v92l-76 42V264z" fill="#78a2ff"/>
  <rect x="276" y="248" width="138" height="126" rx="22" fill="#eef3ff" stroke="#0b1020" stroke-width="12"/>
  <path d="M302 286h86M302 319h68M302 350h42" stroke="#315baf" stroke-width="14" stroke-linecap="round"/>
</svg>`
await sharp(Buffer.from(svg))
  .png()
  .toFile(fileURLToPath(new URL("../assets/icon.png", import.meta.url)))
