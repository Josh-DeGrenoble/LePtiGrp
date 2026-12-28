import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setOnline } from '../test/setup'

// Faux Supabase : enregistre les appels, renvoie ce que le test a prévu
type Call = { table: string; op: string; values?: Record<string, unknown>; match: Record<string, unknown> }
const calls: Call[] = []
let nextResult: (c: Call) => { data?: unknown; error: { message: string } | null } = () => ({ data: { id: 42 }, error: null })
vi.mock('./supabase', () => {
  const from = (table: string) => {
    const mk = (op: string, values?: Record<string, unknown>) => {
      const call: Call = { table, op, values, match: {} }
      const q = {
        eq: (k: string, v: unknown) => { call.match[k] = v; return q },
        is: (k: string, v: unknown) => { call.match[k] = v; return q },
        select: () => q, single: () => q,
        then: (res: (r: unknown) => unknown) => { calls.push(call); return Promise.resolve(nextResult(call)).then(res) },
      }
      return q
    }
    return { insert: (v: Record<string, unknown>) => mk('insert', v), update: (v: Record<string, unknown>) => mk('update', v), delete: () => mk('delete'), upsert: (v: Record<string, unknown>) => mk('upsert', v) }
  }
  return { supabase: { from }, errMsg: (e: { message: string }) => e.message }
})
const notified: string[] = []
vi.mock('../components/Dialog', () => ({ notify: (t: string) => notified.push(t) }))
vi.mock('./crash', () => ({ reportCrash: () => {} }))

const load = async () => { vi.resetModules(); return import('./offlineDb') }

beforeEach(() => { calls.length = 0; notified.length = 0; localStorage.clear(); setOnline(true); nextResult = () => ({ data: { id: 42 }, error: null }) })

describe('écritures hors ligne', () => {
  it('en ligne : écrit tout de suite', async () => {
    const db = await load()
    const r = await db.dbWrite({ table: 'lists', op: 'update', values: { name: 'Courses' }, match: { id: 'L1' } })
    expect(r.queued).toBeUndefined()
    expect(calls).toHaveLength(1)
  })
  it('hors ligne : mis en file, rejoué dans l’ordre au retour du réseau, id local remplacé', async () => {
    const db = await load()
    setOnline(false)
    const temp = db.tempId()
    await db.dbWrite({ table: 'list_items', op: 'insert', values: { content: 'Pain' }, temp })
    await db.dbWrite({ table: 'list_items', op: 'update', values: { content: 'Pain complet' }, match: { id: temp } })
    expect(calls).toHaveLength(0)
    expect(db.pendingWrites()).toBe(2)
    setOnline(true)
    await db.flushWrites()
    expect(calls.map((c) => c.op)).toEqual(['insert', 'update'])
    expect(calls[1].match.id).toBe(42)  // l'id local négatif est remplacé par le vrai
    expect(db.pendingWrites()).toBe(0)
  })
  it('la file survit à un redémarrage de l’appli', async () => {
    let db = await load()
    setOnline(false)
    await db.dbWrite({ table: 'lists', op: 'delete', match: { id: 'L1' } })
    db = await load()
    expect(db.pendingWrites()).toBe(1)
  })
  it('écriture refusée au rejeu : l’utilisateur est prévenu (plus de perte silencieuse)', async () => {
    const db = await load()
    setOnline(false)
    await db.dbWrite({ table: 'expenses', op: 'insert', values: { amount: 12 } })
    setOnline(true)
    nextResult = () => ({ error: { message: 'new row violates row-level security policy' } })
    await db.flushWrites()
    await new Promise((r) => setTimeout(r, 20))
    expect(db.pendingWrites()).toBe(0)
    expect(notified).toHaveLength(1)
    expect(notified[0]).toContain('une dépense')
  })
  it('session pas prête ou expirée au rejeu : gardé pour plus tard, rien de perdu', async () => {
    const db = await load()
    setOnline(false)
    await db.dbWrite({ table: 'expenses', op: 'insert', values: { amount: 12 } })
    setOnline(true)
    for (const message of ['JWT expired', 'TypeError: Failed to fetch (session pas encore prête)']) {
      nextResult = () => ({ error: { message } })
      await db.flushWrites()
      expect(db.pendingWrites()).toBe(1)
    }
    expect(notified).toHaveLength(0)
  })
  it('doublon (déjà enregistré avant la coupure) : pas d’alerte', async () => {
    const db = await load()
    setOnline(false)
    await db.dbWrite({ table: 'list_items', op: 'insert', values: { content: 'x' } })
    setOnline(true)
    nextResult = () => ({ error: { message: 'duplicate key value violates unique constraint' } })
    await db.flushWrites()
    await new Promise((r) => setTimeout(r, 20))
    expect(notified).toHaveLength(0)
  })
  it('coupure pendant le rejeu : on garde la file', async () => {
    const db = await load()
    setOnline(false)
    await db.dbWrite({ table: 'lists', op: 'delete', match: { id: 'L1' } })
    setOnline(true)
    nextResult = () => ({ error: { message: 'Failed to fetch' } })
    await db.flushWrites()
    expect(db.pendingWrites()).toBe(1)
  })
})
