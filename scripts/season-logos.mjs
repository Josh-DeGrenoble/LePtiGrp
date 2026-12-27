// Génère public/logo/<saison>.svg, -192.png, -512.png et -maskable.png (icône d'écran d'accueil) à partir de src/lib/season.ts
// Lancer : node scripts/season-logos.mjs (après une modif des dessins)
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import * as mod from '../src/lib/season.ts'  // Node ≥ 22.18 lit le TypeScript directement
const { chromium } = createRequire(import.meta.url)('playwright')
mkdirSync('public/logo', { recursive: true })
// icônes de l'appli Android (android/) : même dessin sans fond, le fond est une couleur de l'icône adaptative
const android = 'android/app/src/main/res/drawable-xxxhdpi'
mkdirSync(android, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage()
for (const { key } of mod.SEASONS) {
  const svg = mod.seasonSvgFile(key)
  writeFileSync(`public/logo/${key}.svg`, svg)
  const shot = async (size, file, html) => {
    await page.setViewportSize({ width: size, height: size })
    await page.setContent(`<style>*{margin:0}body{background:transparent}</style>${html}`)
    await page.screenshot({ path: `public/logo/${file}`, omitBackground: true })
  }
  const sized = (n) => svg.replace('<svg ', `<svg width="${n}" height="${n}" `)
  await shot(192, `${key}-192.png`, sized(192))
  await shot(512, `${key}-512.png`, sized(512))
  // maskable : fond plein bord à bord, dessin réduit dans la zone sûre (80 %)
  const bg = /<rect width="130" height="130" rx="42" fill="([^"]+)"/.exec(svg)[1]
  await shot(512, `${key}-maskable.png`, `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 130 130"><rect width="130" height="130" fill="${bg}"/><g transform="translate(13 13) scale(.8)">${mod.SEASON_SVG[key]}</g></svg>`)
  await page.setViewportSize({ width: 432, height: 432 })
  await page.setContent(`<style>*{margin:0}body{background:transparent}</style><svg xmlns="http://www.w3.org/2000/svg" width="432" height="432" viewBox="0 0 130 130"><g transform="translate(27.3 27.3) scale(.58)">${mod.SEASON_SVG[key].replace(/<rect width="130" height="130" rx="42"[^>]*>/, '')}</g></svg>`)
  await page.screenshot({ path: `${android}/logo_${key}.png`, omitBackground: true })
}
await browser.close()
