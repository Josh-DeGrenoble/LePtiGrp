import { afterEach, beforeEach, expect, test, vi } from 'vitest'

type Cb = (p: { new: object; old: object }) => void
const h = vi.hoisted(() => ({ row: null as unknown, error: null as unknown, loads: 0, on: [] as { event: string; table: string; cb: unknown }[], removed: 0 }))
vi.mock('./supabase', () => {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => { h.loads++; return { data: h.row, error: h.error } } }
  const ch = { on: (_: string, o: { event: string; table: string }, cb: unknown) => { h.on.push({ ...o, cb }); return ch }, subscribe: () => ch }
  return { supabase: { from: () => q, removeChannel: () => { h.removed++ } }, liveChannel: () => ch, onResubscribe: () => () => {} }
})
vi.mock('./offlineDb', () => ({ flushWrites: async () => {} }))
import { current, subscribe, withLiveTodo } from './todoLive'

const item = (id: number, content: string, claims: object[] = []) =>
  ({ id, list_id: 'l', content, list_claims: claims, position: id, category: null, qty_kind: 'take', quantity: null, level: null })
const listOf = (...list_items: object[]) => ({ id: 'l', name: 'Raclette', categories: [], list_items })
const settle = () => vi.advanceTimersByTimeAsync(400)
const fire = (event: string, table: string, p: { new?: object; old?: object }) => {
  for (const o of h.on) if (o.event === event && o.table === table) (o.cb as Cb)({ new: {}, old: {}, ...p })
  return settle()
}
const at = '2027-01-01T10:00:00Z'
const text = (l: string) => withLiveTodo({ text: 'figé', todo: { l, n: 'Raclette', i: [{ x: 'Pain', q: '' }], r: 0 } }, at).text
const target = new EventTarget()

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', Object.assign(target, { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
  Object.assign(h, { row: null, error: null, loads: 0, on: [], removed: 0 })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

test('le rappel suit les coches, ajouts et suppressions', async () => {
  h.row = listOf(item(1, 'Pain'), item(2, 'Sel'))
  const fn = vi.fn(), off = [subscribe('a', fn), subscribe('a', () => {})]
  await settle()
  expect(h.loads).toBe(1)  // deux rappels du même pense-bête : un seul chargement
  expect(text('a')).toContain('Pain')
  h.row = listOf(item(1, 'Pain', [{ item_id: 1, user_id: 'lea', qty: null }]), item(2, 'Sel'))
  await fire('*', 'list_claims', { new: { item_id: 1 } })
  expect(text('a')).toBe('📝 Raclette, reste à prendre : Sel')
  expect(fn).toHaveBeenCalledTimes(2)
  h.row = listOf(item(2, 'Sel'), item(3, 'Cidre'))
  await fire('INSERT', 'list_items', { new: { id: 3 } })
  expect(text('a')).toContain('Cidre')
  h.row = listOf(item(3, 'Cidre', [{ item_id: 3, user_id: 'lea', qty: null }]))
  await fire('DELETE', 'list_items', { old: { id: 2 } })
  expect(text('a')).toContain('plus rien à prendre')
  const n = h.loads
  await fire('*', 'list_claims', { new: { item_id: 99 } })  // autre pense-bête
  expect(h.loads).toBe(n)
  off.forEach((f) => f())
  expect(h.removed).toBe(1)
})

test('sans réseau : liste du message ; pense-bête supprimé : signalé', async () => {
  h.error = { message: 'Failed to fetch' }
  const off = subscribe('b', () => {})
  await settle()
  expect(current('b', at)).toBeNull()
  expect(text('b')).toBe('figé')
  h.error = null
  target.dispatchEvent(new Event('online'))
  await settle()
  expect(current('b', at)?.gone).toBe(true)
  expect(text('b')).toBe('figé')
  off()
})
