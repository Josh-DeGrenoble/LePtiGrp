// Génère public/logo/<saison>.svg et <saison>-192.png à partir de src/lib/season.ts
// Lancer : node scripts/season-logos.mjs (après une modif des dessins)
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as mod from '../src/lib/season.ts'  // Node ≥ 22.18 lit le TypeScript directement
const { chromium } = createRequire(import.meta.url)('playwright')
mkdirSync('public/logo', { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 192, height: 192 } })
for (const { key } of mod.SEASONS) {
  const svg = mod.seasonSvgFile(key)
  writeFileSync(`public/logo/${key}.svg`, svg)
  await page.setContent(`<style>*{margin:0}body{background:transparent}</style>${svg.replace('<svg ', '<svg width="192" height="192" ')}`)
  await page.screenshot({ path: `public/logo/${key}-192.png`, omitBackground: true })
}
await browser.close()
