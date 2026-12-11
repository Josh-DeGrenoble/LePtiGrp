import type { PollKind } from './supabase'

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
