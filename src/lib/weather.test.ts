import { describe, expect, it } from 'vitest'
import { rainLine, type DayDetail } from './weather'

const day = (pct: (h: number) => number, w: Partial<DayDetail['w']> = {}) => ({
  w: { kind: 'cloud', drops: 1, max: 8, min: 2, ...w },
  hours: Array.from({ length: 24 }, (_, h) => ({ time: `${String(h).padStart(2, '0')}:00`, rainPct: pct(h) })),
}) as Pick<DayDetail, 'w' | 'hours'>
const say = (...a: Parameters<typeof rainLine>) => rainLine(...a).replace(/\u00a0/g, ' ')
const between = (a: number, b: number) => (h: number) => h >= a && h < b ? 80 : 5

describe('rainLine', () => {
  it('sec ou faible risque', () => {
    expect(say(day(() => 5))).toBe('Pas de pluie prévue')
    expect(say(day((h) => h === 4 ? 35 : 0))).toBe('Risque de pluie faible (35 %)')
  })
  it('donne le créneau, jusqu’à minuit compris', () => {
    expect(say(day(between(14, 18)))).toBe('Pluie de 14 h à 18 h')
    expect(say(day(between(20, 24)))).toBe('Pluie de 20 h à minuit')
    expect(say(day(between(0, 24)))).toBe('Pluie toute la journée')
  })
  it('aujourd’hui : ne parle que des heures à venir', () => {
    expect(say(day(between(10, 18)), 15)).toBe('Pluie jusqu’à 18 h')
    expect(say(day(between(6, 10)), 15)).toBe('Pas de pluie prévue')
  })
  it('précipitations coupées par une vraie pause', () => {
    expect(say(day((h) => h === 8 || h === 19 ? 70 : 0))).toBe('Pluie par moments entre 8 h et 20 h')
    expect(say(day((h) => h === 8 || h === 10 ? 70 : 0))).toBe('Pluie de 8 h à 11 h')
  })
  it('neige', () => { expect(say(day(between(8, 17), { snow: true }))).toBe('Neige de 8 h à 17 h') })
})
