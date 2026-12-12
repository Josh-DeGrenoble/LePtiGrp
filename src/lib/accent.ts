import { TAG_COLORS } from './friends'

/**
 * Couleur principale de l'appli (bleu roi par défaut), au choix parmi la palette des tags, gardée sur l'appareil.
 * Pour toute l'appli, chaque couleur de tag a une version un peu adoucie (moins « flash », texte blanc lisible).
 */
// 2 lignes de 7 pastilles : les 8 couleurs des tags + 6 en plus
export const ACCENTS = [...TAG_COLORS, '#4f46e5', '#f97316', '#0ea5e9', '#84cc16', '#d946ef', '#92400e']
const SOFT: Record<string, string> = {
  '#2563eb': '#2563eb', // bleu roi
  '#f59e0b': '#d4901a', // jaune
  '#10b981': '#1f9b74', // vert
  '#ec4899': '#cf4d8a', // rose
  '#ef4444': '#d24b4b', // rouge
  '#14b8a6': '#1e968a', // turquoise
  '#8b5cf6': '#7a5ad8', // violet
  '#64748b': '#5b6b80', // ardoise
  '#4f46e5': '#4f46e5', // indigo
  '#f97316': '#e06a26', // orange
  '#0ea5e9': '#1a8cc2', // bleu ciel
  '#84cc16': '#5f9a1c', // vert pomme
  '#d946ef': '#b048c6', // fuchsia
  '#92400e': '#8a5a36', // marron
}
export const appColor = (tag: string) => SOFT[tag] ?? tag

/** Luminance relative (WCAG) d'une couleur #rrggbb */
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
/** Texte lisible sur une couleur : blanc s'il atteint le seuil WCAG (4,5:1), sinon le plus contrasté des deux */
export function textOn(bg: string) {
  if (!/^#[0-9a-f]{6}$/i.test(bg)) return '#fff'
  const white = contrast(bg, '#ffffff'), dark = contrast(bg, '#111111')
  return white >= 4.5 || white >= dark ? '#fff' : '#111'
}
const KEY = 'accent'

export function getAccent(): string {
  try { const v = localStorage.getItem(KEY); return v && ACCENTS.includes(v) ? v : ACCENTS[0] } catch { return ACCENTS[0] }
}
export function applyAccent(v = getAccent()) {
  const root = document.documentElement
  root.style.setProperty('--primary', appColor(v))
  root.style.setProperty('--mine', appColor(v))
  // jaune, vert, turquoise… : texte foncé sur les boutons et mes bulles (le blanc y serait illisible)
  root.style.setProperty('--primary-text', textOn(appColor(v)))
  root.style.setProperty('--mine-text', textOn(appColor(v)))
  // jaune : les messages épinglés (jaunes aussi) prennent une autre couleur
  if (v === '#f59e0b') root.dataset.accent = 'amber'; else delete root.dataset.accent
  const cal = calendarColors(appColor(v))
  root.style.setProperty('--cal-conv', cal.conv)
  root.style.setProperty('--cal-friends', cal.friends)
}

/** Teinte (0-360) et saturation (0-1) d'une couleur #rrggbb */
function hsl(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  const l = (max + min) / 2
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  let h = 0
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: (h * 60 + 360) % 360, s }
}
const hueGap = (a: string, b: string) => { const d = Math.abs(hsl(a).h - hsl(b).h); return Math.min(d, 360 - d) }

// le rouge est réservé aux événements refusés (« Je ne viens pas »)
const RED = '#e11d48'
// couleurs de secours du calendrier, dans l'ordre de préférence
const CAL_POOL = ['#16a34a', '#7a5ad8', '#4f46e5', '#d4901a', '#1a8cc2']

/**
 * Couleurs du calendrier, bien distinctes entre elles et du rouge des refus :
 * conv = couleur de l'appli (sauf si elle est trop proche du rouge ou trop grise), amis = une autre teinte éloignée.
 */
export function calendarColors(primary: string) {
  const conv = hsl(primary).s >= 0.3 && hueGap(primary, RED) >= 40 ? primary
    : CAL_POOL.find((c) => hueGap(c, RED) >= 40 && c !== '#16a34a') ?? CAL_POOL[1]
  const friends = CAL_POOL.find((c) => c !== conv && hueGap(c, conv) >= 60 && hueGap(c, RED) >= 50) ?? CAL_POOL[0]
  return { conv, friends }
}
export function setAccent(v: string) {
  try { localStorage.setItem(KEY, v) } catch { /* rien */ }
  applyAccent(v)
}

/** Couleurs des tags sans celles trop proches de la couleur de l'appli (pour colorer à côté de --primary) */
export function tagColorsBesideAccent(): string[] {
  const acc = getAccent(), a = appColor(acc)
  const grey = (c: string) => hsl(c).s < 0.2 // gris : pas de teinte à comparer
  const far = TAG_COLORS.filter((c) => c !== acc && (grey(c) || grey(a) || hueGap(c, a) >= 30))
  return far.length >= 3 ? far : TAG_COLORS.filter((c) => c !== acc)
}
