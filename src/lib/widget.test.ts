import { beforeEach, describe, expect, it, vi } from 'vitest'
const calls: string[] = []
let linked = true
vi.mock('./supabase', () => ({ supabase: {
  auth: { getSession: async () => ({ data: { session: { user: { id: 'moi' } } } }) },
  rpc: async (fn: string) => { calls.push(fn); return { error: null, data: fn === 'widget_link' ? 'neuf' : { linked } } },
} }))
const store = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
vi.stubGlobal('location', { origin: 'https://x.fr' })
const { widgetIntent, linkWidget, setGlass } = await import('./widget')
const parse = (u: string) => new URL(u.split('#Intent')[0].replace('intent://', 'https://')).searchParams

describe('lien vers les widgets Android', () => {
  beforeEach(() => store.clear())
  it('est réservé à notre appli et passe la ville, le thème et les couleurs', () => {
    store.set('weather', JSON.stringify({ on: true, city: { name: 'Saint-Martin d’Hères', lat: 45.17, lon: 5.76 } }))
    store.set('theme', 'dark')
    const u = widgetIntent('abc', 'day', 'https://x.fr')
    expect(u).toContain(';package=fr.leptigrp.app;')
    expect(u.split('#')[0]).not.toContain('+')
    const q = parse(u)
    expect(q.get('token')).toBe('abc'); expect(q.get('add')).toBe('day'); expect(q.get('city')).toBe('Saint-Martin d’Hères'); expect(q.get('lat')).toBe('45.17')
    expect(q.get('theme')).toBe('dark'); for (const k of ['c1', 'c2', 'c3', 'c4', 'c5']) expect(q.get(k)).toMatch(/^#[0-9a-f]{6}$/)
  })
  it('météo désactivée : pas de ville ; simple mise à jour : pas d’ajout', () => {
    store.set('weather', JSON.stringify({ on: false, city: { name: 'Lyon', lat: 1, lon: 2 } }))
    const q = parse(widgetIntent('abc', undefined, 'https://x.fr'))
    expect(q.has('lat')).toBe(false); expect(q.has('add')).toBe(false)
  })
  it('favorites au choix dans le widget météo, 6 au plus, ville affichée comprise', () => {
    const c = (name: string, i: number) => ({ name, lat: i, lon: i }), favs = 'ABCDEFG'.split('').map(c)
    store.set('weather', JSON.stringify({ on: true, city: c('Z', 9), favs }))
    const q = () => (JSON.parse(parse(widgetIntent('abc', 'meteo', 'https://x.fr')).get('cities')!) as string[][]).map((x) => x[0]).join('')
    expect(q()).toBe('ZABCDE')
    store.set('weather', JSON.stringify({ on: true, city: favs[2], favs: favs.slice(0, 3) }))
    expect(q()).toBe('ABC')
  })
  it('fond du thème par défaut, noir ou blanc transparent au choix', () => {
    const glass = () => parse(widgetIntent('abc', 'big', 'https://x.fr')).get('glass')
    expect(glass()).toBe('theme')
    setGlass('white')
    expect(glass()).toBe('white')
  })
  it('pense-bête : autorisé pour ce jeton, puis transmis avec le widget', async () => {
    calls.length = 0
    const q = parse(await linkWidget('list', false, { id: 'L1' }))
    expect(calls).toEqual(['widget_link', 'widget_allow_list']); expect(q.get('add')).toBe('list'); expect(q.get('list')).toBe('L1'); expect(q.has('widget')).toBe(false)
    const change = parse(await linkWidget(undefined, false, { id: 'L2', widget: '42' }))
    expect(change.has('add')).toBe(false); expect(change.get('widget')).toBe('42')
  })
  it('garde le jeton du téléphone, sauf s’il est révoqué ou à un autre compte', async () => {
    const token = async () => { calls.length = 0; return parse(await linkWidget('week')).get('token') }
    expect(await token()).toBe('neuf'); expect(calls).toEqual(['widget_link'])
    store.set('widget-token', 'moi:ancien'); linked = true
    expect(await token()).toBe('ancien'); expect(calls).toEqual(['widget_events'])
    linked = false
    expect(await token()).toBe('neuf')
    store.set('widget-token', 'autre:ancien'); linked = true
    expect(await token()).toBe('neuf'); expect(store.get('widget-token')).toBe('moi:neuf')
  })
})
