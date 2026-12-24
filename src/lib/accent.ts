/**
 * Couleur principale de l'appli, au choix parmi 14 teintes, gardée sur l'appareil.
 * Jaune, bleu océan et marron gardent leur ancienne clé (choix déjà enregistrés conservés).
 * Chaque clé a sa version « appli » (texte lisible dessus).
 */
// 2 lignes de 7 pastilles (19/12 : nouvelle palette, plus douce)
export const ACCENTS = [
  '#0ea5e9', '#2b4c7e', '#7b6fc4', '#8e4a77', '#c0607a', '#e07a5f', '#c2603e',
  '#f59e0b', '#7d8a3a', '#5f8d6e', '#2f7d5b', '#1f7a80', '#92400e', '#4a5563',
]
const SOFT: Record<string, string> = {
  '#0ea5e9': '#1a8cc2', // bleu océan (gardé, couleur par défaut)
  '#2b4c7e': '#2b4c7e', // bleu nuit
  '#7b6fc4': '#7b6fc4', // lavande
  '#8e4a77': '#8e4a77', // prune
  '#c0607a': '#c0607a', // vieux rose
  '#e07a5f': '#d96f53', // corail
  '#c2603e': '#c2603e', // terracotta
  '#f59e0b': '#d4901a', // jaune (gardé)
  '#7d8a3a': '#7d8a3a', // olive
  '#5f8d6e': '#5f8d6e', // sauge
  '#2f7d5b': '#2f7d5b', // sapin
  '#1f7a80': '#1f7a80', // pétrole
  '#92400e': '#8a5a36', // marron (gardé)
  '#4a5563': '#4a5563', // anthracite
}
// anciennes couleurs retirées → la plus proche de la nouvelle palette
const OLD: Record<string, string> = {
  '#2563eb': '#0ea5e9', '#4f46e5': '#2b4c7e', '#10b981': '#2f7d5b', '#ec4899': '#c0607a', '#ef4444': '#c2603e',
  '#14b8a6': '#1f7a80', '#8b5cf6': '#7b6fc4', '#64748b': '#4a5563', '#f97316': '#e07a5f', '#84cc16': '#7d8a3a', '#d946ef': '#8e4a77',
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
  try { let v = localStorage.getItem(KEY); if (v && OLD[v]) v = OLD[v]; return v && ACCENTS.includes(v) ? v : ACCENTS[0] } catch { return ACCENTS[0] }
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
  // couleurs des catégories (calendrier, comptes, pages d'outils) : --cat-1 = couleur de l'appli, puis la suite de la liste
  palette(v).slice(0, 3).forEach((c, i) => root.style.setProperty(`--cat-${i + 1}`, c))
}

/**
 * Couleurs des catégories, les mêmes partout et toujours dans cet ordre (choix de Jo, 24/12) :
 * couleur de l'appli (= perso), vert, jaune, bleu, marron. Le rouge (--danger) reste réservé à « Je ne viens pas ».
 */
// teintes prises dans les couleurs de l'appli (ACCENTS) : sapin, jaune, bleu océan, marron
const CATEGORY = { vert: appColor('#2f7d5b'), jaune: appColor('#f59e0b'), bleu: appColor('#0ea5e9'), marron: appColor('#92400e') }
// couleurs de la liste trop proches de celle de l'appli : sautées, la suivante prend la place
const TOO_CLOSE: Record<string, (keyof typeof CATEGORY)[]> = {
  '#0ea5e9': ['bleu'], // bleu océan
  '#2b4c7e': ['bleu'], // bleu nuit
  '#7b6fc4': ['bleu'], // lavande
  '#8e4a77': ['marron'], // prune
  '#e07a5f': ['jaune'], // corail
  '#c2603e': ['marron'], // terracotta
  '#f59e0b': ['jaune'], // jaune
  '#7d8a3a': ['vert'], // olive
  '#5f8d6e': ['vert'], // sauge
  '#2f7d5b': ['vert'], // sapin
  '#1f7a80': ['vert', 'bleu'], // pétrole
  '#92400e': ['marron'], // marron
}
/** Liste des couleurs à donner aux blocs d'un écran, dans l'ordre d'affichage (3 au moins) */
export function palette(accent = getAccent()): string[] {
  const skip = TOO_CLOSE[accent] ?? []
  return [appColor(accent), ...(Object.keys(CATEGORY) as (keyof typeof CATEGORY)[]).filter((k) => !skip.includes(k)).map((k) => CATEGORY[k])]
}
export function setAccent(v: string) {
  try { localStorage.setItem(KEY, v) } catch { /* rien */ }
  applyAccent(v)
}
