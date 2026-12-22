import { describe, expect, it } from 'vitest'
import type { List, ListItem } from './supabase'
import { todoOf, todoText, TODO_MAX } from './todo'

const list = { id: 'l', name: 'Raclette', categories: ['Boissons'] } as unknown as List
let n = 0
const item = (content: string, o: Partial<ListItem> = {}): ListItem =>
  ({ id: ++n, list_id: 'l', content, created_at: '', list_claims: [], position: n, category: null, qty_kind: 'take', quantity: null, level: null, ...o })
const claim = (qty: number | null) => [{ item_id: 1, user_id: 'lea', qty }]

describe('reste à prendre', () => {
  it('garde ce qui manque, avec la quantité restante, dans l’ordre des catégories', () => {
    const t = todoOf(list, [
      item('Cidre', { category: 'Boissons', quantity: '2 bouteilles' }), item('Pain', { list_claims: claim(null) }),
      item('Fromage', { quantity: '3 kg', list_claims: claim(1) }), item('Patates', { quantity: '2 kg', list_claims: claim(2) }),
      item('Sel', { qty_kind: 'left', level: 25 }),
    ])!
    expect(todoText(t)).toBe('📝 Raclette, reste à prendre :\n• Fromage (2 kg)\n• Sel (25 % restant)\n• Cidre (2 bouteilles)')
  })
  it('un seul élément : une phrase ; tout est pris : rien', () => {
    expect(todoText(todoOf(list, [item('Pain')])!)).toBe('📝 Raclette, reste à prendre : Pain')
    expect(todoOf(list, [item('Pain', { list_claims: claim(null) })])).toBeNull()
  })
  it('longue liste raccourcie', () => {
    const t = todoOf(list, Array.from({ length: TODO_MAX + 2 }, (_, i) => item(`x${i}`)))!
    expect(t.i).toHaveLength(TODO_MAX)
    expect(todoText(t)).toMatch(/\+ 2 autres$/)
  })
})
