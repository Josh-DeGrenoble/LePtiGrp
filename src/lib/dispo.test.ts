import { describe, expect, it } from 'vitest'
import { dispoRange, dispoSlots, dispoTicks, isHere, openEdge, spanLabel, type Hours } from './dispo'

const h = (n: number) => n * 60
const p = (from: number | null, to: number | null): Hours => ({ from: from == null ? null : h(from), to: to == null ? null : h(to) })
const range = (...people: Hours[]) => { const r = dispoRange(people); return r && [r.start / 60, r.end / 60] }

describe('chacun ses heures : échelle de la barre', () => {
  it('min et max = heures indiquées, sans arrondi', () => {
    expect(range(p(19, 23), p(20, 22))).toEqual([19, 23])
    expect(range(p(19.25, 22.5))).toEqual([19.25, 22.5])
  })
  it('seulement des heures de départ : 4 h, ou plus si quelqu’un arrive tard', () => {
    expect(range(p(14, null))).toEqual([14, 18])
    expect(range(p(14, null), p(19, null))).toEqual([14, 20])
    expect(range(p(22, null))).toEqual([22, 24])
  })
  it('une fin indiquée et une personne sans fin : fin + 1 h', () => {
    expect(range(p(14, 18), p(15, null))).toEqual([14, 19])
    expect(range(p(14, 16), p(19, null))).toEqual([14, 20])
    expect(range(p(14, 23.5), p(15, null))).toEqual([14, 24])
  })
  it('une personne sans début : début - 1 h ; seulement des fins : 4 h', () => {
    expect(range(p(14, 18), p(null, 17))).toEqual([13, 18])
    expect(range(p(14, 18), p(null, 12))).toEqual([11, 18])
    expect(range(p(null, 18))).toEqual([14, 18])
    expect(range(p(null, 2))).toEqual([0, 2])
  })
  it('bord ouvert seulement du côté où quelqu’un n’a pas mis d’heure', () => {
    const open = (...people: Hours[]) => { const r = dispoRange(people)!; return [r.openStart, r.openEnd] }
    expect(open(p(19, 23), p(20, 22))).toEqual([false, false])
    expect(open(p(14, 18), p(15, null))).toEqual([false, true])
    expect(open(p(14, 18), p(null, 17))).toEqual([true, false])
    expect(open(p(14, null), p(null, 17))).toEqual([true, true])
    expect(open(p(14, 18), p(null, null))).toEqual([false, false])
  })
  it('trois points : tranches entières, au moins 7 % de la barre', () => {
    const edge = (a: number, b: number, side: 'start' | 'end') => openEdge(dispoSlots({ start: h(a), end: h(b) }), side)
    expect(edge(14, 18, 'end')).toBeCloseTo(1 / 8)
    expect(edge(10, 24, 'end')).toBeCloseTo(2 / 28)
    expect(edge(14, 18.25, 'end')).toBeCloseTo(0.75 / 4.25)
    expect(edge(23.5, 24, 'start')).toBe(0.25)
  })
  it('aucune heure : pas de barre', () => expect(range(p(null, null))).toBeNull())
  it('baisser l’heure max ne laisse pas de tranche vide au bord', () => {
    for (const to of [23, 22.5, 22.25, 20.75]) {
      const me = p(19, to), slots = dispoSlots(dispoRange([me])!)
      expect(slots.every(([a, b]) => isHere(me, a, b))).toBe(true)
      expect(slots[slots.length - 1][1]).toBe(h(to))
    }
  })
  it('repères : bords exacts, heures rondes entre les deux', () => {
    expect(dispoTicks({ start: h(19), end: h(23) })).toEqual([19, 20, 21, 22, 23].map(h))
    expect(dispoTicks({ start: h(19.5), end: h(22.25) })).toEqual([19.5, 20, 21, 22.25].map(h))
  })
  it('libellés', () => {
    expect([spanLabel(h(19), h(23)), spanLabel(h(19), null), spanLabel(null, h(23)), spanLabel(null, null)]).toEqual(['19h–23h', 'dès 19h', 'jusqu\'à 23h', ''])
  })
})
