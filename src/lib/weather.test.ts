import { describe, expect, it } from 'vitest'
import { rainLine, rainMm, toWeather, type DayDetail } from './weather'

type H = DayDetail['hours'][number]
const day = (pct: (h: number) => number, snow: (h: number) => boolean = () => false) => ({
  elevation: 200,
  hours: Array.from({ length: 24 }, (_, h) => ({
    time: `${String(h).padStart(2, '0')}:00`, rainPct: pct(h), temp: 1, mm: 0, snow: 0, snowLine: snow(h) ? 100 : 1500, w: { kind: 'cloud', drops: 0, max: 1, min: 1 },
  }) as H),
})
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
  it('dit si c’est de la neige, de la pluie ou les deux', () => {
    expect(say(day(between(8, 17), () => true))).toBe('Neige de 8 h à 17 h')
    expect(say(day(between(8, 17), (h) => h < 12))).toBe('Pluie et neige de 8 h à 17 h')
    expect(say(day((h) => h === 4 ? 35 : 0, () => true))).toBe('Risque de neige faible (35 %)')
  })
})

describe('pluie ou neige', () => {
  it('toWeather : 7 cm de neige = 10 mm d’eau', () => {
    expect(toWeather(73, 10, 0, -2, 7).snow).toBe(true)
    expect(toWeather(73, 10, 2, -1, 3.5).mix).toBe(true)
    expect(toWeather(61, 10, 5, 2, 0)).toMatchObject({ drops: 2 })
  })
  it('rainMm retire l’eau tombée en neige', () => {
    expect(rainMm(10, 7)).toBeCloseTo(0)
    expect(rainMm(10, 3.5)).toBeCloseTo(5)
    expect(rainMm(4, 0)).toBe(4)
  })
})
