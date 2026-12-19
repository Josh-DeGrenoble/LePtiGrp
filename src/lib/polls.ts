import { useSyncExternalStore } from 'react'
import type { Poll, PollKind } from './supabase'

/** Types de réponses proposés à la création d'un sondage ('dates' = choix dont les réponses sont des jours) */
export type PollType = PollKind | 'dates'
export const POLL_TYPES: { key: PollType; emoji: string; label: string; hint: string }[] = [
  { key: 'choice',  emoji: '☑️', label: 'Choix',       hint: 'Les réponses que tu proposes, à cocher.' },
  { key: 'dates',   emoji: '📅', label: 'Dates',       hint: 'Trouver un jour : chacun coche ceux qui lui vont.' },
  { key: 'stars',   emoji: '⭐', label: 'Étoiles',     hint: 'Chacun donne une note de 1 à 5 étoiles.' },
  { key: 'scale',   emoji: '🔟', label: 'Note /10',    hint: 'Chacun donne une note de 1 à 10.' },
  { key: 'percent', emoji: '💯', label: 'Pourcentage', hint: 'Chacun répond de 0 à 100 %.' },
  { key: 'number',  emoji: '🔢', label: 'Nombre',      hint: 'Chacun donne un nombre (budget, heure, combien…).' },
  { key: 'text',    emoji: '✍️', label: 'Texte',       hint: 'Chacun écrit sa réponse.' },
]

const num = (v: number) => v.toLocaleString('fr-FR', { maximumFractionDigits: 2 })

/** Une réponse, lisible : ★★★★☆, 7/10, 80 %, 12,5 */
export function answerLabel(kind: PollKind, value: number | null, body?: string | null): string {
  if (kind === 'text') return body ?? ''
  if (value === null) return ''
  if (kind === 'stars') return '★'.repeat(value) + '☆'.repeat(Math.max(0, 5 - value))
  if (kind === 'scale') return `${value}/10`
  if (kind === 'percent') return `${value} %`
  return num(value)
}

/** Moyenne lisible (étoiles, note, %, nombre) */
export function averageLabel(kind: PollKind, avg: number): string {
  if (kind === 'stars') return `${num(Math.round(avg * 10) / 10)} / 5`
  if (kind === 'scale') return `${num(Math.round(avg * 10) / 10)} / 10`
  if (kind === 'percent') return `${num(Math.round(avg))} %`
  return num(Math.round(avg * 100) / 100)
}
export const fmtNum = num

/** Logo du sondage selon son type (dates = choix avec des jours) */
export function pollEmoji(p: Pick<Poll, 'kind' | 'dates'> | null | undefined): string {
  if (!p) return '📊'
  const key: PollType = (!p.kind || p.kind === 'choice') && p.dates ? 'dates' : p.kind ?? 'choice'
  return POLL_TYPES.find((t) => t.key === key)?.emoji ?? '📊'
}

// Type des sondages déjà chargés (PollCard les note) : le titre du message dans le chat prend le bon logo
const known = new Map<string, string>()
const subs = new Set<() => void>()
function cached(id: string): string | undefined {
  if (!known.has(id)) {
    try { const v = localStorage.getItem(`cache:poll:${id}`); if (v) known.set(id, pollEmoji(JSON.parse(v))) } catch { /* rien */ }
  }
  return known.get(id)
}
export function notePoll(p: Poll) {
  const e = pollEmoji(p)
  if (known.get(p.id) === e) return
  known.set(p.id, e); subs.forEach((f) => f())
}
export const pollEmojiOf = (id: string) => cached(id) ?? '📊'
export function usePollEmoji(id: string | null | undefined): string {
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => (id ? pollEmojiOf(id) : '📊'))
}
/** « 📊 Sondage : … » (écrit par le serveur) avec le logo du type */
export const withPollEmoji = (text: string, emoji: string) => text.replace(/^📊/u, emoji)

/**
 * Heure à envoyer pour « clôturer maintenant ». L'horloge du téléphone peut avancer de quelques secondes
 * ou minutes sur celle du serveur : avec l'heure exacte, le serveur croyait le sondage encore ouvert
 * (« Le vote commence à la clôture des réponses »). On recule donc de 2 minutes.
 */
export const closeNow = () => new Date(Date.now() - 120_000).toISOString()

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const MONTHS = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc']
/** Date d'une réponse de sondage de dates (anciens sondages : on relit « Sam. 29 nov. », année la plus proche) */
export function optionDate(p: Pick<Poll, 'dates' | 'options'>, i: number): string | null {
  if (p.dates?.[i]) return p.dates[i]
  const m = p.options[i].toLowerCase().match(/(\d{1,2})\s+([a-zéû]+)/)
  const mo = m ? MONTHS.findIndex((x) => m[2].startsWith(x.slice(0, 3))) : -1
  if (!m || mo < 0) return null
  const now = new Date(), d = new Date(now.getFullYear(), mo, Number(m[1]))
  if (+d < +now - 180 * 864e5) d.setFullYear(d.getFullYear() + 1)
  return ymd(d)
}

/** Sondage de choix dont toutes les réponses sont des jours → affiché en calendrier */
export function isDatePoll(p: Poll | null | undefined): boolean {
  return !!p && (!p.kind || p.kind === 'choice') && p.options.length > 0 && (!!p.dates || p.options.every((_, i) => optionDate(p, i)))
}
