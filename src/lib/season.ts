/**
 * Logos de saison : le logo de l'appli change tout seul selon la date (Noël, Halloween…).
 * Fichiers dans public/logo/<clé>.svg et <clé>-192.png (générés par scripts/season-logos.mjs à partir de SEASON_SVG).
 * ⚠ Les dates sont recopiées dans le petit script de index.html (écran de démarrage) : garder les deux pareils.
 * L'icône de l'écran d'accueil du téléphone, elle, ne change pas (Android ne relit le manifeste que rarement, iOS jamais).
 */
export type Season = 'noel' | 'nouvelan' | 'valentin' | 'avril' | 'paques' | 'ete' | 'halloween'

export const SEASONS: { key: Season; name: string; when: string }[] = [
  { key: 'nouvelan', name: 'Nouvel an', when: '27 déc → 2 janv' },
  { key: 'valentin', name: 'Saint-Valentin', when: '10 → 14 févr' },
  { key: 'avril', name: "Poisson d'avril", when: '1er avril' },
  { key: 'paques', name: 'Pâques', when: 'Semaine de Pâques' },
  { key: 'ete', name: 'Été', when: '1er juil → 31 août' },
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
  if (m === 7 || m === 8) return 'ete'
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

/* ---------- Dessins (130 × 130, même base que icon-v3.svg) ---------- */

const NAVY = '#1e2a3a'
const W = '#fff'
const base = (bg: string, extra = '', heads = `<circle cx="65" cy="48.4" r="20.7" fill="${W}"/>`) =>
  `<rect width="130" height="130" rx="42" fill="${bg}"/>${heads}<circle cx="36.3" cy="77.1" r="16.1" fill="${W}"/><circle cx="93.8" cy="77.1" r="16.1" fill="${W}"/>${extra}`
const dots = (pts: [number, number, number][], fill: string, op = 1) =>
  pts.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" opacity="${op}"/>`).join('')

export const SEASON_SVG: Record<Season, string> = {
  // Bonnet de Père Noël + flocons
  noel: base(NAVY,
    dots([[20, 30, 2.2], [34, 18, 1.6], [104, 44, 1.8], [22, 106, 1.6], [110, 104, 2], [65, 112, 1.6], [46, 40, 1.3]], W, .55)
    + `<path d="M45 35 C47 20 58 9 74 9 C86 9 94 15 98 24 L91 29 C88 23 83 20 78 21 C82 25 84 30 85 35 Z" fill="#e23b3b"/>`
    + `<circle cx="96" cy="27" r="6" fill="${W}"/><rect x="41" y="30" width="48" height="10" rx="5" fill="${W}"/>`
    + `<rect x="41" y="30" width="48" height="10" rx="5" fill="none" stroke="#dbe4ee" stroke-width="1.2"/>`),
  // Chapeau de fête doré + confettis
  nouvelan: base(NAVY,
    `<path d="M65 9 L78 34 L52 34 Z" fill="#f5b82e"/><path d="M59.3 20 L70.7 20 L73.3 25 L56.7 25 Z" fill="#e23b3b"/>`
    + `<circle cx="65" cy="9" r="4.5" fill="#ffe08a"/>`
    + `<rect x="18" y="26" width="6" height="3" rx="1.2" fill="#f472b6" transform="rotate(-30 21 27)"/>`
    + `<rect x="100" y="22" width="6" height="3" rx="1.2" fill="#34d399" transform="rotate(25 103 23)"/>`
    + `<rect x="106" y="48" width="6" height="3" rx="1.2" fill="#f5b82e" transform="rotate(-15 109 49)"/>`
    + `<rect x="14" y="52" width="6" height="3" rx="1.2" fill="#60a5fa" transform="rotate(40 17 53)"/>`
    + `<rect x="60" y="106" width="6" height="3" rx="1.2" fill="#f472b6" transform="rotate(20 63 107)"/>`
    + dots([[32, 40, 1.8], [96, 36, 1.8], [22, 100, 1.6], [108, 100, 1.8]], '#ffe08a')),
  // La tête du milieu devient un cœur
  valentin: base(NAVY,
    dots([[24, 30, 2], [106, 30, 2]], '#fb7185', .7),
    `<path d="M65 70 C57 63 42 54 42 41 C42 32 49 26 56 26 C60 26 63 28 65 31 C67 28 70 26 74 26 C81 26 88 32 88 41 C88 54 73 63 65 70 Z" fill="#fb4d6d"/>`),
  // Un poisson orange accroché dans le dos
  avril: base(NAVY,
    `<g transform="translate(4 -3) rotate(-18 100 32)"><ellipse cx="100" cy="32" rx="14" ry="8" fill="#fb923c"/><path d="M85 32 L76 24 L76 40 Z" fill="#fb923c"/>`
    + `<circle cx="107" cy="30" r="2" fill="${NAVY}"/><path d="M96 26 Q98 32 96 38" stroke="#fdba74" stroke-width="1.6" fill="none"/></g>`),
  // Oreilles de lapin + œufs
  paques: base(NAVY,
    `<ellipse cx="18" cy="108" rx="5" ry="6.5" fill="#fde047"/><ellipse cx="112" cy="108" rx="5" ry="6.5" fill="#f9a8d4"/>`
    + `<ellipse cx="65" cy="112" rx="4.5" ry="6" fill="#86efac"/>`,
    `<g transform="rotate(-14 55 22)"><ellipse cx="55" cy="18" rx="7.5" ry="17" fill="${W}"/><ellipse cx="55" cy="18" rx="3.8" ry="12" fill="#f9a8d4"/></g>`
    + `<g transform="rotate(14 75 22)"><ellipse cx="75" cy="18" rx="7.5" ry="17" fill="${W}"/><ellipse cx="75" cy="18" rx="3.8" ry="12" fill="#f9a8d4"/></g>`
    + `<circle cx="65" cy="48.4" r="20.7" fill="${W}"/>`),
  // Ciel bleu, soleil, lunettes de soleil
  ete: base('#0f8fd1',
    `<rect x="45" y="41" width="17" height="12" rx="5" fill="#1e2a3a"/><rect x="68" y="41" width="17" height="12" rx="5" fill="#1e2a3a"/>`
    + `<rect x="60" y="44" width="10" height="3" rx="1.5" fill="#1e2a3a"/><rect x="48" y="43.5" width="5" height="2.5" rx="1.2" fill="#ffffff" opacity=".45"/>`
    + `<rect x="71" y="43.5" width="5" height="2.5" rx="1.2" fill="#ffffff" opacity=".45"/>`,
    `<circle cx="104" cy="26" r="11" fill="#ffd43b"/>`
    + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<rect x="102.5" y="6" width="3" height="6" rx="1.5" fill="#ffd43b" transform="rotate(${a} 104 26)"/>`).join('')
    + `<circle cx="65" cy="48.4" r="20.7" fill="${W}"/>`),
  // Trois fantômes sous la lune
  halloween: base('#26183d',
    `<ellipse cx="58" cy="47" rx="3" ry="4.2" fill="#26183d"/><ellipse cx="72" cy="47" rx="3" ry="4.2" fill="#26183d"/><ellipse cx="65" cy="57" rx="3.2" ry="3.8" fill="#26183d"/>`
    + `<ellipse cx="31" cy="76" rx="2.4" ry="3.4" fill="#26183d"/><ellipse cx="41.5" cy="76" rx="2.4" ry="3.4" fill="#26183d"/>`
    + `<ellipse cx="88.5" cy="76" rx="2.4" ry="3.4" fill="#26183d"/><ellipse cx="99" cy="76" rx="2.4" ry="3.4" fill="#26183d"/>`,
    `<path d="M108 14 A15 15 0 1 0 116 40 A12 12 0 1 1 108 14 Z" fill="#fb923c"/>`
    + dots([[22, 24, 1.4], [36, 14, 1.1], [18, 46, 1.1], [110, 58, 1.2]], W, .6)
    + `<circle cx="65" cy="48.4" r="20.7" fill="${W}"/>`),
}

export const seasonSvgFile = (s: Season) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 130 130">${SEASON_SVG[s]}</svg>`
