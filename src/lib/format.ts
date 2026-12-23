const pad = (n: number) => String(n).padStart(2, '0')
export const hhmm = (d: Date) => `${pad(d.getHours())}h${pad(d.getMinutes())}`

function dayDiff(d: Date, now = new Date()) {
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  return Math.round((b - a) / 86400000)
}

/** Liste des convs : "12h55", "Hier", "Avant hier", "lun.", "12/03" */
export function shortDate(iso: string) {
  const d = new Date(iso)
  const diff = dayDiff(d)
  if (diff === 0) return hhmm(d)
  if (diff === 1) return 'Hier'
  if (diff === 2) return 'Avant hier'
  if (diff < 7) return d.toLocaleDateString('fr-FR', { weekday: 'short' })
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`
}

/** Messages : "12h55", "Hier 17h12", "Avant hier 20h37", "12/03 20h37" */
export function messageDate(iso: string) {
  const d = new Date(iso)
  const diff = dayDiff(d)
  if (diff === 0) return hhmm(d)
  if (diff === 1) return `Hier ${hhmm(d)}`
  if (diff === 2) return `Avant hier ${hhmm(d)}`
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hhmm(d)}`
}

/** Date d'événement (AAAA-MM-JJ) : « Sam. 28 nov. », avec l'année si ce n'est pas cette année */
export function eventLabel(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const s = date.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', ...(y !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Temps restant d'un épinglage : "2j", "4h", "12min", "--" (sans limite) */
export function remaining(until: string | null) {
  if (!until) return '--'
  const ms = new Date(until).getTime() - Date.now()
  if (ms <= 0) return ''
  const min = Math.ceil(ms / 60000)
  if (min < 60) return `${min}min`
  const h = Math.round(min / 60)
  if (h < 24) return `${h}h`
  return `${Math.round(h / 24)}j`
}

/** Pour la recherche : minuscules, sans accents ("Inès" = "ines" = "INES") */
export const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** Message supprimé : « Photo supprimée », « Message supprimé »… selon ce qu'il contenait */
/** Pièce jointe en une ligne (liste des discussions, réponse, notif) : vocal ou fichier */
export const fileLabel = (f: { n: string; a?: { d: number } }) => f.a ? `🎤 Message vocal (${voiceTime(f.a.d)})` : `📎 ${f.n}`
/** 0:07, 2:59 : secondes entières écoulées */
export const voiceTime = (s: number) => { const t = Math.max(0, Math.floor(s + 0.05)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` }

export const deletedLabel = (k?: string | null) => k === 'photo' ? 'Photo supprimée' : k === 'video' ? 'Vidéo supprimée' : k === 'file' ? 'Fichier supprimé' : 'Message supprimé'

/** Carte d'un outil dans le chat : seulement sa création ou sa suppression, pas les modifs que le serveur
 *  regroupe à la suite dans les 10 min (elles peuvent même avoir poussé la 1re ligne dehors). */
const TOOL_NEW = { list: '📝 Nouveau pense-bête', ledger: '💶 Nouveau compte', event: '📅 Nouvel événement', santa: '🎅 Nouveau Père Noël secret', poll: '📊 Nouveau sondage' }
export function toolLine(content: string | null | undefined, tool?: keyof typeof TOOL_NEW | null) {
  const first = (content ?? '').split('\n')[0]
  return /^(📝|📅|🎅|🗑|💶 Nouveau compte$)/u.test(first) ? first : tool ? TOOL_NEW[tool] : first
}
