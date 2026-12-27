import { describe, expect, it } from 'vitest'
import { categoryCheck } from './notes'
import type { ListItem } from './supabase'

const item = (id: number, claims: [string, number | null][] = [], quantity: string | null = null) => ({
  id, quantity, qty_kind: 'take', list_claims: claims.map(([user_id, qty]) => ({ item_id: id, user_id, qty })),
}) as unknown as ListItem
const ids = (l: ListItem[]) => l.map((i) => i.id)

describe('cocher toute une catégorie', () => {
  it('coche seulement ce qui reste à prendre', () => {
    const r = categoryCheck([item(1, [['moi', null]]), item(2, [['lea', null]]), item(3)], 'moi')
    expect([r.checked, r.some, ids(r.targets)]).toEqual([false, true, [3]])
  })
  it('rien de pris : case vide, tout est à cocher', () => {
    const r = categoryCheck([item(1), item(2)], 'moi')
    expect([r.checked, r.some, ids(r.targets)]).toEqual([false, false, [1, 2]])
  })
  it('tout est pris : décoche mes coches, jamais celles des autres', () => {
    const r = categoryCheck([item(1, [['moi', null]]), item(2, [['lea', null]])], 'moi')
    expect([r.checked, r.some, ids(r.targets)]).toEqual([true, false, [1]])
  })
  it('quantité prise en partie par un autre : il en reste à prendre', () => {
    expect(ids(categoryCheck([item(1, [['lea', 1]], '3')], 'moi').targets)).toEqual([1])
  })
  it('tout pris par les autres : rien à basculer', () => {
    expect(categoryCheck([item(1, [['lea', null]])], 'moi').targets).toEqual([])
  })
})
