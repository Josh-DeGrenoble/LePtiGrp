import { describe, expect, it } from 'vitest'
import { pickDay } from './pickDay'

const d = (n: number) => new Date(2027, 0, n)

describe('jours d\'un événement', () => {
  it('un seul jour : le jour touché remplace l\'autre, sans se désélectionner', () => {
    expect(pickDay({ day: d(5), end: null }, d(8), false)).toEqual({ day: d(8), end: null })
    expect(pickDay({ day: d(5), end: null }, d(5), false)).toEqual({ day: d(5), end: null })
  })
  it('toucher le 1er jour le désélectionne, puis on en choisit un autre, même plus tard', () => {
    const none = pickDay({ day: d(5), end: null }, d(5), true)
    expect(none).toEqual({ day: null, end: null })
    expect(pickDay(none, d(8), true)).toEqual({ day: d(8), end: null })
  })
  it('le dernier jour est gardé tant que le nouveau début est avant', () => {
    const none = pickDay({ day: d(5), end: d(10) }, d(5), true)
    expect(none).toEqual({ day: null, end: d(10) })
    expect(pickDay(none, d(7), true)).toEqual({ day: d(7), end: d(10) })
    expect(pickDay(none, d(12), true)).toEqual({ day: d(12), end: null })
  })
  it('toucher le dernier jour le désélectionne', () => {
    expect(pickDay({ day: d(5), end: d(10) }, d(10), true)).toEqual({ day: d(5), end: null })
  })
  it('un jour après le début = la fin, un jour avant = nouveau début', () => {
    expect(pickDay({ day: d(5), end: null }, d(8), true)).toEqual({ day: d(5), end: d(8) })
    expect(pickDay({ day: d(5), end: d(8) }, d(3), true)).toEqual({ day: d(3), end: d(8) })
  })
})
