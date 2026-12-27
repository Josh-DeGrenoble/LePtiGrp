import { describe, expect, it } from 'vitest'
import { balances, fillShares, occurrences, parts, settle } from './ledger'
import type { Expense } from './supabase'

const exp = (o: Partial<Expense>): Expense => ({
  id: 1, ledger_id: 'l', label: 'x', amount: 10, paid_by: 'a', split: ['a', 'b'], spent_at: '2026-01-31', created_at: '2026-01-31T10:00:00Z',
  repeat: null, repeat_until: null, ...o,
} as Expense)
const at = (s: string) => Date.parse(s)
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

describe('occurrences (dépenses récurrentes)', () => {
  it('une dépense simple a lieu une fois', () => {
    expect(occurrences(exp({}), at('2026-06-01'))).toHaveLength(1)
  })
  it('chaque mois : le 31 janvier tombe le dernier jour des mois courts', () => {
    const ds = occurrences(exp({ repeat: 'month', spent_at: '2026-01-31T12:00:00' }), at('2026-05-15')).map(ymd)
    expect(ds).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
  })
  it('chaque année : le 29 février devient le 28 les années non bissextiles', () => {
    const ds = occurrences(exp({ repeat: 'year', spent_at: '2024-02-29T12:00:00' }), at('2026-03-01')).map(ymd)
    expect(ds).toEqual(['2024-02-29', '2025-02-28', '2026-02-28'])
  })
  it('chaque semaine, arrêtée à repeat_until', () => {
    const ds = occurrences(exp({ repeat: 'week', spent_at: '2026-03-02T12:00:00', repeat_until: '2026-03-20T00:00:00' }), at('2026-06-01'))
    expect(ds.map(ymd)).toEqual(['2026-03-02', '2026-03-09', '2026-03-16'])
  })
  it('rien dans le futur', () => {
    expect(occurrences(exp({ repeat: 'month', spent_at: '2026-01-10T12:00:00' }), at('2026-01-20'))).toHaveLength(1)
  })
})

describe('balances et remboursements', () => {
  it('la somme des soldes vaut toujours 0, centimes compris', () => {
    const b = balances([exp({ amount: 10, split: ['a', 'b', 'c'] }), exp({ amount: 7.01, paid_by: 'b', split: ['a', 'b', 'c'] })], at('2026-06-01'))
    expect([...b.values()].reduce((s, v) => s + v, 0)).toBe(0)
    expect(b.get('a')).toBe(1000 - 334 - 234)
  })
  it('une dépense récurrente compte autant de fois qu’elle a eu lieu', () => {
    const b = balances([exp({ amount: 30, repeat: 'month', spent_at: '2026-01-05T12:00:00' })], at('2026-03-10'))
    expect(b.get('b')).toBe(-1500 * 3)
  })
  it('qui doit à qui : rembourse exactement les soldes', () => {
    const b = new Map([['a', 5000], ['b', -2000], ['c', -3000], ['d', 0]])
    const s = settle(b)
    expect(s.reduce((n, x) => n + x.cents, 0)).toBe(5000)
    expect(s.every((x) => x.to === 'a')).toBe(true)
    expect(s).toHaveLength(2)
  })
  it('personne ne doit rien : aucun remboursement', () => {
    expect(settle(new Map([['a', 0], ['b', 0]]))).toEqual([])
  })
})

describe('répartition par montant ou pourcentage', () => {
  it('parts égales inchangées', () => {
    expect(parts({ amount: 10, split: ['a', 'b', 'c'] })).toEqual([334, 333, 333])
  })
  it('par montant', () => {
    expect(parts({ amount: 50, split: ['a', 'b'], split_mode: 'amount', shares: [30, 20] })).toEqual([3000, 2000])
  })
  it('par pourcentage : les centimes restants vont aux premiers', () => {
    expect(parts({ amount: 10, split: ['a', 'b', 'c'], split_mode: 'percent', shares: [33.33, 33.33, 33.34] })).toEqual([334, 333, 333])
    expect(parts({ amount: 99.99, split: ['a', 'b'], split_mode: 'percent', shares: [70, 30] })).toEqual([7000, 2999])
  })
  it('les soldes restent à 0 au total', () => {
    const b = balances([exp({ amount: 77.77, split: ['a', 'b', 'c'], split_mode: 'percent', shares: [12.5, 50, 37.5] })], at('2026-06-01'))
    expect([...b.values()].reduce((s, v) => s + v, 0)).toBe(0)
  })
  it('fillShares : les cases vides se partagent le reste', () => {
    expect(fillShares('amount', 5000, [20, null, null])).toEqual([20, 15, 15])
    expect(fillShares('percent', 0, [null, null, null])).toEqual([33.34, 33.33, 33.33])
    expect(fillShares('amount', 5000, [60, null])).toBeNull()
    expect(fillShares('amount', 5000, [20, 20])).toBeNull()
  })
})

describe('remboursement (montant négatif)', () => {
  it('le gaz remboursé 100 € à a est partagé entre a, b et c', () => {
    const b = balances([
      exp({ amount: 300, paid_by: 'a', split: ['a', 'b', 'c'] }),
      exp({ amount: -100, paid_by: 'a', split: ['a', 'b', 'c'] }),
    ], at('2026-06-01'))
    // a a payé 300 et reçu 100 : net 200 pour 3, on lui doit 133,33
    expect(b.get('a')).toBe(13333)
    expect([...b.values()].reduce((s, v) => s + v, 0)).toBe(0)
  })
  it('parts négatives : arrondi inférieur, total exact', () => {
    expect(parts({ amount: -10, split: ['a', 'b', 'c'] })).toEqual([-333, -333, -334])
    expect(parts({ amount: -99.99, split: ['a', 'b'], split_mode: 'percent', shares: [70, 30] })).toEqual([-6999, -3000])
    expect(parts({ amount: -50, split: ['a', 'b'], split_mode: 'amount', shares: [-30, -20] })).toEqual([-3000, -2000])
  })
})
