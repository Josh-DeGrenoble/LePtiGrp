import { describe, expect, it } from 'vitest'
import { eventWhen, monthBars, nextOccurrence, occurrenceEnd, occursOn, spanOf } from './tools'

const ev = (o: Record<string, unknown>) => ({ day: '2026-03-02', end_day: null, repeat: null, repeat_until: null, ...o }) as Parameters<typeof occursOn>[0]

describe('calendrier : récurrences', () => {
  it('événement simple : seulement son jour', () => {
    expect(occursOn(ev({}), '2026-03-02')).toBe(true)
    expect(occursOn(ev({}), '2026-03-03')).toBe(false)
  })
  it('chaque semaine, jusqu’à la date de fin de récurrence', () => {
    const e = ev({ repeat: 'week', repeat_until: '2026-03-20' })
    expect(occursOn(e, '2026-03-09')).toBe(true)
    expect(occursOn(e, '2026-03-10')).toBe(false)
    expect(occursOn(e, '2026-03-23')).toBe(false)
  })
  it('chaque mois : même jour du mois', () => {
    const e = ev({ repeat: 'month', day: '2026-01-15' })
    expect(occursOn(e, '2026-04-15')).toBe(true)
    expect(occursOn(e, '2026-04-16')).toBe(false)
  })
  it('chaque année', () => {
    expect(occursOn(ev({ repeat: 'year', day: '2025-07-14' }), '2027-07-14')).toBe(true)
  })
})

describe('calendrier : plusieurs jours', () => {
  it('un week-end couvre ses 3 jours', () => {
    const e = ev({ day: '2026-03-06', end_day: '2026-03-08' })
    expect(spanOf(e)).toBe(2)
    expect(['2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09'].map((d) => occursOn(e, d))).toEqual([false, true, true, true, false])
    expect(occurrenceEnd(e, '2026-03-06')).toBe('2026-03-08')
  })
  it('passage à l’heure d’été sans décalage', () => {
    expect(spanOf(ev({ day: '2026-03-28', end_day: '2026-03-30' }))).toBe(2)
  })
  it('prochaine occurrence : celle en cours si elle n’est pas finie', () => {
    const e = ev({ day: '2026-03-06', end_day: '2026-03-08', repeat: 'week' })
    expect(nextOccurrence(e, '2026-03-07')).toBe('2026-03-06')
    expect(nextOccurrence(e, '2026-03-09')).toBe('2026-03-13')
  })
  it('événement passé : plus de prochaine occurrence', () => {
    expect(nextOccurrence(ev({}), '2026-03-03')).toBeNull()
    expect(nextOccurrence(ev({ repeat: 'week', repeat_until: '2026-03-10' }), '2026-03-11')).toBeNull()
  })
})

describe('eventWhen', () => {
  it('un seul jour : jour de la semaine gardé', () => {
    expect(eventWhen('2026-12-05', '20:00:00')).toBe('Sam. 5 déc. à 20h')
  })
  it('plusieurs jours : début et fin, sans jour de la semaine', () => {
    expect(eventWhen('2026-12-05', null, undefined, '2026-12-08')).toBe('5 – 8 déc.')
    expect(eventWhen('2026-12-05', '20:30:00', undefined, '2026-12-08')).toBe('5 – 8 déc., dès 20h30')
    expect(eventWhen('2026-12-30', null, undefined, '2027-01-02')).toBe('30 déc. – 2 janv.')
  })
  it('format long : année une seule fois si elle ne change pas', () => {
    const long = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } as const
    expect(eventWhen('2026-11-29', null, long, '2026-12-02')).toBe('29 novembre – 2 décembre 2026')
    expect(eventWhen('2026-12-30', null, long, '2027-01-02')).toBe('30 décembre 2026 – 2 janvier 2027')
  })
})

describe('monthBars', () => {
  // décembre 2026 commence un mardi
  const cells = [null, ...Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`)]
  const bars = (...l: Parameters<typeof ev>[0][]) => monthBars(cells, l.map(ev)).map(({ week, col, len, first, last, lane }) => ({ week, col, len, first, last, lane }))
  it('ignore les événements d\'un seul jour', () => expect(bars({ day: '2026-12-05' })).toEqual([]))
  it('coupe le trait à la fin de la semaine', () => {
    expect(bars({ day: '2026-12-05', end_day: '2026-12-07' })).toEqual([
      { week: 0, col: 5, len: 2, first: true, last: false, lane: 0 },
      { week: 1, col: 0, len: 1, first: false, last: true, lane: 0 },
    ])
  })
  it('reste ouvert quand l\'événement déborde du mois', () => {
    expect(bars({ day: '2026-11-29', end_day: '2026-12-02' })).toEqual([{ week: 0, col: 1, len: 2, first: false, last: true, lane: 0 }])
    expect(bars({ day: '2026-12-30', end_day: '2027-01-02' })).toEqual([{ week: 4, col: 2, len: 2, first: true, last: false, lane: 0 }])
  })
  it('deux en même temps = deux lignes, le 3e est laissé de côté', () => {
    const d = { day: '2026-12-08', end_day: '2026-12-10' }
    expect(bars(d, d, d).map((b) => b.lane)).toEqual([0, 1])
  })
  it('une seule ligne de jours (accueil) : pas de coupure en fin de semaine', () => {
    const days = cells.filter((d): d is string => !!d)
    expect(monthBars(days, [ev({ day: '2026-12-05', end_day: '2026-12-09' })], days.length)).toMatchObject([{ week: 0, col: 4, len: 5, first: true, last: true }])
  })
  it('suit la récurrence', () => {
    expect(bars({ day: '2026-12-04', end_day: '2026-12-05', repeat: 'week' }).map((b) => [b.week, b.col, b.len])).toEqual([[0, 4, 2], [1, 4, 2], [2, 4, 2], [3, 4, 2]])
  })
})
