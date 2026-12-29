import type { CalEvent } from './supabase'
import { ymdOf } from './tools'

/** Jours fériés et fêtes de France, calculés sur le téléphone. Mêmes règles dans android/…/Holidays.java (widgets). */
export type Holiday = { day: string; title: string; off: boolean }
/** Sous la forme d'un événement du calendrier (jamais enregistré, non modifiable) */
export type HolidayEvent = CalEvent & { holiday: true; off: boolean; event_replies: { user_id: string; going: boolean }[]; event_files?: { id: string }[] }

/** Dimanche de Pâques (calendrier grégorien) */
export function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1, 12)
}
const plus = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)
/** n-ième dimanche du mois (1 = janvier) */
const sunday = (y: number, month: number, n: number) => { const d = new Date(y, month - 1, 1, 12); return plus(d, (7 - d.getDay()) % 7 + 7 * (n - 1)) }

export function holidaysOf(y: number): Holiday[] {
  const e = easter(y), on = (m: number, d: number) => new Date(y, m - 1, d, 12)
  // fête des mères : dernier dimanche de mai, ou le premier de juin si c'est la Pentecôte
  const may = plus(on(5, 31), -on(5, 31).getDay()), pentecost = plus(e, 49)
  const mothers = ymdOf(may) === ymdOf(pentecost) ? plus(may, 7) : may
  const all: [Date, string, boolean?][] = [
    [on(1, 1), "Jour de l'An", true], [on(1, 6), 'Épiphanie'], [on(2, 2), 'Chandeleur'], [on(2, 14), 'Saint-Valentin'], [plus(e, -47), 'Mardi gras'],
    [sunday(y, 3, 1), 'Fête des grands-mères'], [on(4, 1), "Poisson d'avril"], [e, 'Pâques'], [plus(e, 1), 'Lundi de Pâques', true],
    [on(5, 1), 'Fête du Travail', true], [on(5, 8), 'Victoire 1945', true], [plus(e, 39), 'Ascension', true], [pentecost, 'Pentecôte'], [plus(e, 50), 'Lundi de Pentecôte', true],
    [mothers, 'Fête des mères'], [sunday(y, 6, 3), 'Fête des pères'], [on(6, 21), 'Fête de la musique'], [on(7, 14), 'Fête nationale', true], [on(8, 15), 'Assomption', true],
    [on(10, 31), 'Halloween'], [on(11, 1), 'Toussaint', true], [on(11, 11), 'Armistice 1918', true], [on(12, 25), 'Noël', true], [on(12, 31), 'Saint-Sylvestre'],
  ]
  return all.map(([d, title, off = false]) => ({ day: ymdOf(d), title, off })).sort((a, b) => a.day.localeCompare(b.day))
}

const cache = new Map<number, HolidayEvent[]>()
/** Fêtes des années données, prêtes pour le calendrier (mêmes objets d'un affichage à l'autre) */
export function holidayEvents(...years: number[]): HolidayEvent[] {
  return [...new Set(years)].flatMap((y) => {
    if (!cache.has(y)) cache.set(y, holidaysOf(y).map((h) => ({
      id: `holiday-${h.day}-${h.title}`, owner_id: '', conversation_id: null, participants: [], created_at: '', title: h.title, day: h.day, at_time: null, place: null,
      repeat: null, repeat_until: null, holiday: true, off: h.off, event_replies: [],
    })))
    return cache.get(y)!
  })
}
