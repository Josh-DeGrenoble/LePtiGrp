/**
 * Logos de saison : le logo de l'appli change tout seul selon la date (Noël, Halloween…).
 * Fichiers dans public/logo/<clé>.svg et <clé>-192.png (générés par scripts/season-logos.mjs à partir de SEASON_SVG).
 * ⚠ Les dates sont recopiées dans le petit script de index.html (écran de démarrage) : garder les deux pareils.
 * L'icône de l'écran d'accueil du téléphone, elle, ne change pas (Android ne relit le manifeste que rarement, iOS jamais).
 */
export type Season = 'noel' | 'nouvelan' | 'valentin' | 'avril' | 'paques' | 'halloween'

export const SEASONS: { key: Season; name: string; when: string }[] = [
  { key: 'nouvelan', name: 'Nouvel an', when: '27 déc → 2 janv' },
  { key: 'valentin', name: 'Saint-Valentin', when: '10 → 14 févr' },
  { key: 'avril', name: "Poisson d'avril", when: '1er avril' },
  { key: 'paques', name: 'Pâques', when: 'Semaine de Pâques' },
  { key: 'halloween', name: 'Halloween', when: '20 → 31 oct' },
  { key: 'noel', name: 'Noël', when: '1er → 26 déc' },
]

/** Dimanche de Pâques (calcul grégorien) */
function easter(y: number): Date {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(y, month - 1, day)
}

/** Saison du jour (ou null = logo classique) */
export function seasonOf(now = new Date()): Season | null {
  const m = now.getMonth() + 1, d = now.getDate(), md = m * 100 + d
  if (md >= 1227 || md <= 102) return 'nouvelan'
  if (m === 12) return 'noel'
  if (md >= 210 && md <= 214) return 'valentin'
  if (md === 401) return 'avril'
  const e = easter(now.getFullYear()).getTime(), t = new Date(now.getFullYear(), m - 1, d).getTime(), day = 864e5
  if (t >= e - 6 * day && t <= e + day) return 'paques'
  if (md >= 1020 && md <= 1031) return 'halloween'
  return null
}

/** Réglage de l'appareil : auto (selon la date), off (toujours classique) ou une saison forcée */
export type SeasonPref = 'auto' | 'off' | Season
const KEY = 'season-logo'
export function getSeasonPref(): SeasonPref {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'off' || SEASONS.some((s) => s.key === v) ? v as SeasonPref : 'auto'
  } catch { return 'auto' }
}

/** Saison affichée sur cet appareil (null = classique) */
export function currentSeason(): Season | null {
  const p = getSeasonPref()
  return p === 'auto' ? seasonOf() : p === 'off' ? null : p
}

export const logoUrl = (s = currentSeason()) => (s ? `/logo/${s}.svg` : '/icon-v3.svg')
export const logoPng = (s: Season | null) => (s ? `/logo/${s}-192.png` : '/icon-v3-192.png')

/** Onglet du navigateur (favicon) + icône si on ajoute l'appli à l'écran d'accueil maintenant */
export function applySeasonLogo() {
  const s = currentSeason()
  document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.setAttribute('href', logoUrl(s))
  if (s) document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.setAttribute('href', logoPng(s))
}

export function setSeasonPref(v: SeasonPref) {
  try { if (v === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, v) } catch { /* rien */ }
  applySeasonLogo()
  window.dispatchEvent(new Event('season-logo'))
}

/* ---------- Dessins (130 × 130, même base que icon-v3.svg : 1 rond en haut, 2 en bas) ---------- */

const NAVY = '#1e2a3a'
const W = '#fff'
const C = { x: 65, y: 48.4, r: 20.7 }, L = { x: 36.3, y: 77.1, r: 16.1 }, R = { x: 93.8, y: 77.1, r: 16.1 }
type Pt = { x: number; y: number; r: number }
const bg = (fill = NAVY) => `<rect width="130" height="130" rx="42" fill="${fill}"/>`
const circle = (p: Pt, fill = W, extra = '') => `<circle cx="${p.x}" cy="${p.y}" r="${p.r}" fill="${fill}"${extra}/>`
const dots = (pts: [number, number, number][], fill: string, op = 1) =>
  pts.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" opacity="${op}"/>`).join('')
const star = (x: number, y: number, s: number, fill: string) =>
  `<path d="M${x} ${y - s} Q${x} ${y} ${x + s} ${y} Q${x} ${y} ${x} ${y + s} Q${x} ${y} ${x - s} ${y} Q${x} ${y} ${x} ${y - s} Z" fill="${fill}"/>`
const confetti = (items: [number, number, number, string][]) =>
  items.map(([x, y, a, c]) => `<rect x="${x - 3}" y="${y - 1.5}" width="6" height="3" rx="1.2" fill="${c}" transform="rotate(${a} ${x} ${y})"/>`).join('')
const clip = (id: string, p: Pt) => `<clipPath id="${id}"><circle cx="${p.x}" cy="${p.y}" r="${p.r}"/></clipPath>`

/** Chapeau de fête posé sur un rond */
const partyHat = (q: Pt, c1: string, c2: string, a = 0, dx = 0) => {
  // dx : décalé sur le côté du rond (et un peu plus bas pour suivre l'arrondi)
  const p = { ...q, x: q.x + dx }, top = q.y - Math.sqrt(q.r * q.r - dx * dx) + 2, h = 20, w = 9
  return `<g transform="rotate(${a} ${p.x} ${top + 2})"><path d="M${p.x} ${top - h} L${p.x + w} ${top + 3} L${p.x - w} ${top + 3} Z" fill="${c1}"/>`
    + `<path d="M${p.x - 5.2} ${top - 8} L${p.x + 5.2} ${top - 8} L${p.x + 6.9} ${top - 4} L${p.x - 6.9} ${top - 4} Z" fill="${c2}"/>`
    + `<circle cx="${p.x}" cy="${top - h}" r="3.4" fill="${c2}"/></g>`
}

/** Boule à facettes (rond du milieu) */
function discoBall(p: Pt) {
  const tones = ['#e8edf3', '#b9c3d0', '#d3dae4', '#9aa7b8', '#f8fafc']
  let tiles = ''
  for (let i = 0, x = p.x - p.r; x < p.x + p.r; x += 6.2, i++)
    for (let j = 0, y = p.y - p.r; y < p.y + p.r; y += 6.2, j++)
      tiles += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="5.6" height="5.6" fill="${tones[(i * 3 + j * 2 + i * j) % tones.length]}"/>`
  return `<line x1="${p.x}" y1="6" x2="${p.x}" y2="${p.y - p.r}" stroke="#cbd5e1" stroke-width="1.6"/>`
    + `<rect x="${p.x - 4}" y="${p.y - p.r - 3}" width="8" height="5" rx="1.5" fill="#94a3b8"/>`
    + `<g clip-path="url(#ball)">${circle(p, '#7c8a9d')}${tiles}</g>`
    + `<circle cx="${p.x - 7}" cy="${p.y - 8}" r="5" fill="${W}" opacity=".55"/>`
}

/** Cadeau : boîte avec couvercle, ruban et nœud, à la place d'un rond */
const gift = (p: Pt, box: string, lid: string, ribbon: string) => {
  const w = 27, h = 21, x = p.x - w / 2, y = p.y - 6, lw = 31, lh = 8, ly = y - lh + 1
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${box}"/>`
    + `<rect x="${p.x - 3}" y="${y}" width="6" height="${h}" fill="${ribbon}"/>`
    + `<rect x="${p.x - lw / 2}" y="${ly}" width="${lw}" height="${lh}" rx="2.5" fill="${lid}"/>`
    + `<rect x="${p.x - 3}" y="${ly}" width="6" height="${lh}" fill="${ribbon}"/>`
    + `<rect x="${x}" y="${y + 1}" width="${w}" height="2" fill="#000" opacity=".12"/>`
    + `<ellipse cx="${p.x - 6.5}" cy="${ly - 4.5}" rx="7" ry="4.2" transform="rotate(-25 ${p.x - 6.5} ${ly - 4.5})" fill="none" stroke="${ribbon}" stroke-width="3.2"/>`
    + `<ellipse cx="${p.x + 6.5}" cy="${ly - 4.5}" rx="7" ry="4.2" transform="rotate(25 ${p.x + 6.5} ${ly - 4.5})" fill="none" stroke="${ribbon}" stroke-width="3.2"/>`
    + `<circle cx="${p.x}" cy="${ly - 1.5}" r="3.2" fill="${ribbon}"/>`
}

/** Œuf de Pâques à la place d'un rond */
const egg = (p: Pt, k = 1) => {
  const rx = p.r * .92 * k, ry = p.r * 1.12 * k, cy = p.y + 1
  return { rx, ry, cy, path: `M${p.x} ${cy - ry} C${p.x + rx * .62} ${cy - ry} ${p.x + rx} ${cy - ry * .3} ${p.x + rx} ${cy + ry * .22} C${p.x + rx} ${cy + ry * .74} ${p.x + rx * .56} ${cy + ry} ${p.x} ${cy + ry} C${p.x - rx * .56} ${cy + ry} ${p.x - rx} ${cy + ry * .74} ${p.x - rx} ${cy + ry * .22} C${p.x - rx} ${cy - ry * .3} ${p.x - rx * .62} ${cy - ry} ${p.x} ${cy - ry} Z` }
}
const zigzag = (x0: number, x1: number, y: number, h: number) => {
  let d = `M${x0} ${y}`; for (let x = x0, up = true; x < x1; x += 4, up = !up) d += ` L${x + 4} ${up ? y - h : y}`
  return d
}

export const SEASON_SVG: Record<Season, string> = {
  // Bonnet de Père Noël sur le rond du milieu, cadeaux sur les côtés, flocons
  noel: bg()
    + dots([[20, 30, 2.2], [34, 16, 1.6], [106, 44, 1.8], [22, 108, 1.6], [110, 106, 2], [65, 112, 1.6], [46, 40, 1.3]], W, .55)
    + circle(C)
    + `<path d="M45 35 C47 20 58 9 74 9 C86 9 94 15 98 24 L91 29 C88 23 83 20 78 21 C82 25 84 30 85 35 Z" fill="#e23b3b"/>`
    + `<circle cx="96" cy="27" r="6" fill="${W}"/><rect x="41" y="30" width="48" height="10" rx="5" fill="${W}" stroke="#dbe4ee" stroke-width="1.2"/>`
    + gift(L, '#e23b3b', '#f04b4b', '#f5c542') + gift(R, '#1f9b62', '#26b673', '#f5c542'),

  // Boule à facettes au milieu, chapeaux de fête sur les côtés, confettis
  nouvelan: bg() + `<defs>${clip('ball', C)}</defs>`
    + confetti([[18, 30, -30, '#f472b6'], [104, 20, 25, '#34d399'], [112, 46, -15, '#f5b82e'], [14, 56, 40, '#60a5fa'], [62, 110, 20, '#f472b6'],
      [92, 110, -35, '#60a5fa'], [30, 108, 15, '#f5b82e'], [46, 18, 60, '#34d399']])
    + dots([[34, 34, 1.6], [96, 36, 1.6], [20, 96, 1.5], [110, 96, 1.6], [80, 104, 1.4]], '#ffe08a')
    + star(90, 26, 5, '#ffe08a') + star(40, 26, 3.6, W) + star(108, 64, 3.4, W)
    + discoBall(C) + circle(L) + circle(R) + partyHat(L, '#f5b82e', '#e23b3b', -26, -7) + partyHat(R, '#60a5fa', '#f472b6', 26, 7),

  // Cœur au milieu, petits cœurs autour
  valentin: bg()
    + `<path d="M65 70 C57 63 42 54 42 41 C42 32 49 26 56 26 C60 26 63 28 65 31 C67 28 70 26 74 26 C81 26 88 32 88 41 C88 54 73 63 65 70 Z" fill="#fb4d6d"/>`
    + `<path d="M50 36 C51 32 54 30 57 30" stroke="${W}" stroke-width="2.4" stroke-linecap="round" fill="none" opacity=".6"/>`
    + circle(L) + circle(R)
    + [[24, 28, .55, -15], [104, 24, .62, 12], [16, 54, .38, -8], [112, 52, .42, 10], [40, 14, .32, 0], [90, 12, .35, 8],
      [20, 98, .5, -10], [110, 98, .55, 12], [65, 108, .45, 0], [46, 112, .3, -6], [84, 112, .32, 6]].map(([x, y, k, a]) =>
      `<path transform="translate(${x} ${y}) rotate(${a}) scale(${k})" d="M0 12 C-4 8 -11 4 -11 -2 C-11 -6 -8 -9 -5 -9 C-3 -9 -1 -8 0 -6 C1 -8 3 -9 5 -9 C8 -9 11 -6 11 -2 C11 4 4 8 0 12 Z" fill="${k > .45 ? '#fb7185' : '#fda4af'}"/>`).join(''),

  // Le rond du milieu devient un poisson rond, les deux autres font des bulles
  avril: bg()
    + `<path d="M84 48.4 L100 36 Q97 48.4 100 61 Z" fill="#f97316"/>`
    + circle(C, '#fb923c')
    + `<path d="M62 30 Q70 22 78 31 Z" fill="#f97316"/><path d="M60 66 Q66 74 74 65 Z" fill="#f97316"/>`
    + `<path d="M70 32 Q75 48.4 70 65" stroke="#fdba74" stroke-width="2" fill="none"/><path d="M76 35 Q80 48.4 76 62" stroke="#fdba74" stroke-width="2" fill="none"/>`
    + `<circle cx="55" cy="43" r="5" fill="${W}"/><circle cx="54" cy="43.5" r="2.6" fill="${NAVY}"/>`
    + `<path d="M46 53 Q49 56 52 53" stroke="#9a3412" stroke-width="2" stroke-linecap="round" fill="none"/>`
    + circle(L, W, ' opacity=".9"') + circle(R, W, ' opacity=".9"')
    + `<circle cx="31" cy="71" r="5" fill="${W}"/>`.replace(W, '#e0f2fe')
    + `<circle cx="88.5" cy="71" r="5" fill="#e0f2fe"/>`
    + dots([[40, 50, 3.2], [33, 36, 2.2], [40, 24, 1.6], [103, 52, 2.6], [110, 40, 1.8]], W, .75)
    + `<circle cx="40" cy="50" r="3.2" fill="none" stroke="${W}" stroke-width="1.2" opacity=".9"/>`,

  // 3 œufs de Pâques, celui du milieu avec un beau ruban
  paques: bg() + (() => {
    const l = egg(L, .98), r = egg(R, .98), c = egg(C, .96)
    return `<defs><clipPath id="el"><path d="${l.path}"/></clipPath><clipPath id="er"><path d="${r.path}"/></clipPath><clipPath id="ec"><path d="${c.path}"/></clipPath></defs>`
      + dots([[20, 30, 1.6], [110, 34, 1.8], [22, 108, 1.5], [108, 108, 1.6]], W, .5)
      + `<path d="${l.path}" fill="#f9a8d4"/><g clip-path="url(#el)">`
      + `<path d="${zigzag(L.x - 18, L.x + 18, L.y - 2, 4)}" stroke="${W}" stroke-width="2.4" fill="none" stroke-linejoin="round"/>`
      + `<path d="${zigzag(L.x - 18, L.x + 18, L.y + 8, 4)}" stroke="#f472b6" stroke-width="2.4" fill="none" stroke-linejoin="round"/></g>`
      + `<path d="${r.path}" fill="#86efac"/><g clip-path="url(#er)">`
      + dots([[R.x - 7, R.y - 7, 2.4], [R.x + 5, R.y - 4, 2.4], [R.x - 3, R.y + 5, 2.4], [R.x + 8, R.y + 8, 2.4], [R.x - 10, R.y + 10, 2.2], [R.x + 1, R.y - 15, 2]], W)
      + `</g>`
      + `<path d="${c.path}" fill="#fde68a"/><g clip-path="url(#ec)">`
      + `<rect x="${C.x - 30}" y="${C.y + 5}" width="60" height="7" fill="#8b5cf6"/><rect x="${C.x - 30}" y="${C.y + 6.5}" width="60" height="1.4" fill="#c4b5fd"/>`
      + dots([[C.x - 9, C.y - 9, 2], [C.x + 8, C.y - 12, 2], [C.x, C.y - 3, 2], [C.x - 12, C.y + 18, 2], [C.x + 11, C.y + 19, 2]], '#fbbf24') + `</g>`
      + `<path d="M${C.x} ${C.y + 8.5} C${C.x - 6} ${C.y - 2} ${C.x - 18} ${C.y} ${C.x - 14} ${C.y + 9} C${C.x - 12} ${C.y + 13} ${C.x - 5} ${C.y + 11} ${C.x} ${C.y + 8.5} Z" fill="#7c3aed"/>`
      + `<path d="M${C.x} ${C.y + 8.5} C${C.x + 6} ${C.y - 2} ${C.x + 18} ${C.y} ${C.x + 14} ${C.y + 9} C${C.x + 12} ${C.y + 13} ${C.x + 5} ${C.y + 11} ${C.x} ${C.y + 8.5} Z" fill="#7c3aed"/>`
      + `<path d="M${C.x - 2} ${C.y + 10} L${C.x - 8} ${C.y + 24} L${C.x - 3} ${C.y + 22} L${C.x - 1} ${C.y + 26} Z" fill="#7c3aed"/>`
      + `<path d="M${C.x + 2} ${C.y + 10} L${C.x + 8} ${C.y + 24} L${C.x + 3} ${C.y + 22} L${C.x + 1} ${C.y + 26} Z" fill="#7c3aed"/>`
      + `<circle cx="${C.x}" cy="${C.y + 8.5}" r="3.4" fill="#a78bfa"/>`
  })(),

  // Demi-lune en haut (le reste du rond se devine), citrouille à gauche, fantôme à droite
  halloween: bg('#26183d') + `<defs>${clip('moon', C)}</defs>`
    + dots([[22, 24, 1.4], [36, 14, 1.1], [104, 20, 1.3], [112, 46, 1.1], [18, 104, 1.2], [110, 108, 1.2], [96, 38, 1]], W, .6)
    // demi-lune : le rond complet en transparence, croissant lumineux
    + circle(C, W, ' opacity=".14"')
    + `<g clip-path="url(#moon)"><path d="M${C.x} ${C.y - C.r} A${C.r} ${C.r} 0 0 0 ${C.x} ${C.y + C.r} A${C.r * .55} ${C.r} 0 0 1 ${C.x} ${C.y - C.r} Z" fill="#fde68a"/></g>`
    + dots([[C.x - 12, C.y - 4, 2], [C.x - 8, C.y + 9, 1.4]], '#f5c84c')
    // citrouille
    + `<path d="M${L.x} ${L.y - 14} Q${L.x - 2} ${L.y - 19} ${L.x + 3} ${L.y - 22}" stroke="#4d7c0f" stroke-width="3" stroke-linecap="round" fill="none"/>`
    + `<ellipse cx="${L.x}" cy="${L.y + 1}" rx="17" ry="15" fill="#f97316"/>`
    + `<ellipse cx="${L.x}" cy="${L.y + 1}" rx="7" ry="15" fill="none" stroke="#ea580c" stroke-width="1.6"/>`
    + `<ellipse cx="${L.x}" cy="${L.y + 1}" rx="12.5" ry="15" fill="none" stroke="#ea580c" stroke-width="1.2"/>`
    + `<path d="M${L.x - 9} ${L.y - 3} L${L.x - 5} ${L.y - 7} L${L.x - 3} ${L.y - 2} Z M${L.x + 9} ${L.y - 3} L${L.x + 5} ${L.y - 7} L${L.x + 3} ${L.y - 2} Z" fill="#26183d"/>`
    + `<path d="M${L.x - 10} ${L.y + 3} Q${L.x} ${L.y + 13} ${L.x + 10} ${L.y + 3} L${L.x + 7} ${L.y + 5} L${L.x + 5} ${L.y + 2.5} L${L.x + 2.5} ${L.y + 6} L${L.x} ${L.y + 3} L${L.x - 2.5} ${L.y + 6} L${L.x - 5} ${L.y + 2.5} L${L.x - 7} ${L.y + 5} Z" fill="#26183d"/>`
    // fantôme
    + `<path d="M${R.x - 16.1} ${R.y} A16.1 16.1 0 0 1 ${R.x + 16.1} ${R.y} L${R.x + 16.1} ${R.y + 16} Q${R.x + 13} ${R.y + 12} ${R.x + 10.7} ${R.y + 16} Q${R.x + 8} ${R.y + 20} ${R.x + 5.4} ${R.y + 16} Q${R.x + 2.7} ${R.y + 12} ${R.x} ${R.y + 16} Q${R.x - 2.7} ${R.y + 20} ${R.x - 5.4} ${R.y + 16} Q${R.x - 8} ${R.y + 12} ${R.x - 10.7} ${R.y + 16} Q${R.x - 13} ${R.y + 20} ${R.x - 16.1} ${R.y + 16} Z" fill="${W}"/>`
    + `<ellipse cx="${R.x - 5}" cy="${R.y - 2}" rx="2.6" ry="3.6" fill="#26183d"/><ellipse cx="${R.x + 5}" cy="${R.y - 2}" rx="2.6" ry="3.6" fill="#26183d"/>`
    + `<ellipse cx="${R.x}" cy="${R.y + 6}" rx="2.4" ry="3" fill="#26183d"/>`,
}

export const seasonSvgFile = (s: Season) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 130 130">${SEASON_SVG[s]}</svg>`
