// Heures d'un événement « chacun ses heures » : libellés, échelle et tranches de la barre (logique pure, testée).
const DAY = 24 * 60, HOUR = 60, STEP = 30
/** « 19:30:00 » → 1170 (minutes) */
export const toMin = (t: string | null | undefined) => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0) }
/** 1170 → « 19h30 », 1140 → « 19h », 1440 → « minuit » */
export const hm = (m: number) => m >= DAY ? 'minuit' : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`
/** « 19h–23h », « dès 19h », « jusqu'à 23h » */
export const spanLabel = (from: number | null | undefined, to: number | null | undefined) =>
  from == null ? (to == null ? '' : `jusqu'à ${hm(to)}`) : to == null ? `dès ${hm(from)}` : `${hm(from)}–${hm(to)}`

export type Hours = { from?: number | null; to?: number | null }
/** A donné au moins une heure */
export const hasHours = (p: Hours) => p.from != null || p.to != null
/** Présent pendant (une partie de) la tranche a → b ; heure manquante = pas de limite de ce côté */
export const isHere = (p: Hours, a: number, b: number) => hasHours(p) && (p.from ?? 0) < b && (p.to ?? DAY) > a

/**
 * Début et fin de la barre = heures réellement indiquées (pas d'arrondi, donc pas de vide au bord).
 * Quelqu'un sans heure de fin : dernière heure indiquée + 1 h ; aucune heure de fin du tout : 4 h de créneaux.
 * Pareil dans l'autre sens pour les heures de début.
 * openStart / openEnd : quelqu'un n'a pas mis cette heure, le bord affiché n'est donc pas une vraie limite.
 */
export function dispoRange(people: Hours[]): { start: number; end: number; openStart: boolean; openEnd: boolean } | null {
  const list = people.filter(hasHours)
  if (!list.length) return null
  const froms = list.flatMap((p) => p.from ?? []), tos = list.flatMap((p) => p.to ?? [])
  // toutes les heures comptent : quelqu'un « dès 22h » doit rester visible si les autres partent à 20h
  const min = Math.min(...froms, ...tos), max = Math.max(...froms, ...tos)
  const openStart = froms.length < list.length, openEnd = tos.length < list.length
  const start = !froms.length ? Math.min(max - 4 * HOUR, min - HOUR) : openStart ? min - HOUR : min
  const end = !tos.length ? Math.max(min + 4 * HOUR, max + HOUR) : openEnd ? max + HOUR : max
  return { start: Math.max(0, start), end: Math.min(DAY, end), openStart, openEnd }
}

/** Tranches [a, b] coupées aux heures et demi-heures ; la 1re et la dernière peuvent être plus courtes */
export function dispoSlots({ start, end }: { start: number; end: number }): [number, number][] {
  const slots: [number, number][] = []
  for (let a = start; a < end;) { const b = Math.min(end, (Math.floor(a / STEP) + 1) * STEP); slots.push([a, b]); a = b }
  return slots
}

/** Part de la barre (0 à 1) remplacée par « ••• » à un bord ouvert : tranches entières, assez larges pour les trois points (au plus un quart si la barre est très courte) */
export function openEdge(slots: [number, number][], side: 'start' | 'end'): number {
  const list = side === 'start' ? slots : [...slots].reverse()
  const len = slots[slots.length - 1][1] - slots[0][0]
  let sum = 0
  for (const [a, b] of list) { sum += (b - a) / len; if (sum >= 0.07) break }
  return Math.min(0.25, sum)
}

/** Heures écrites sous la barre : début, fin, et des heures rondes entre les deux sans chevauchement */
export function dispoTicks({ start, end }: { start: number; end: number }): number[] {
  const len = end - start
  const every = [1, 2, 3, 4].find((n) => (n * HOUR) / len >= 0.13) ?? 6
  const gap = (m: number) => (hm(m).length > 3 ? 0.17 : 0.12) * len  // place prise par le libellé du bord
  const mid: number[] = []
  for (let h = Math.ceil(start / HOUR) * HOUR; h < end; h += HOUR) {
    if (h - start >= gap(start) && end - h >= gap(end) && (!mid.length || h - mid[mid.length - 1] >= every * HOUR)) mid.push(h)
  }
  return [start, ...mid, end]
}
