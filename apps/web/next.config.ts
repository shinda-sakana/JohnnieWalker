import type { NextConfig } from "next"
const config: NextConfig = {
  transpilePackages: ["@browser-distill/shared", "@browser-distill/db"],
  serverExternalPackages: ["better-sqlite3"],
}
export default config
