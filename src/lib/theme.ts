/** Thème de l'appli (sur cet appareil) : clair, sombre ou auto (comme le téléphone). ⚠ Même logique dans public/theme.js */
export const THEMES = ['auto', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]
const KEY = 'theme'
const mq = () => matchMedia('(prefers-color-scheme: dark)')

export function getTheme(): Theme {
  try { const v = localStorage.getItem(KEY) as Theme; return THEMES.includes(v) ? v : 'auto' } catch { return 'auto' }
}
export function applyTheme(v = getTheme()) {
  const dark = v === 'dark' || (v === 'auto' && mq().matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  // barre d'état du téléphone : une seule balise theme-color, à la couleur du thème choisi
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
  metas.forEach((m, i) => { if (i > 0) m.remove() })
  const m = metas[0]
  if (m) { m.removeAttribute('media'); m.content = dark ? '#111318' : '#ffffff' }
}
export function setTheme(v: Theme) {
  try { localStorage.setItem(KEY, v) } catch { /* rien */ }
  applyTheme(v)
}
/** En auto, suit le téléphone quand il change de thème (le soir, etc.) */
export function watchTheme() {
  mq().addEventListener('change', () => { if (getTheme() === 'auto') applyTheme() })
}
