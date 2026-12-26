import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('./supabase', () => ({ supabase: {} }))
const store = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
const { widgetIntent } = await import('./widget')
const parse = (u: string) => new URL(u.split('#Intent')[0].replace('intent://', 'https://')).searchParams

describe('lien vers les widgets Android', () => {
  beforeEach(() => store.clear())
  it('est réservé à notre appli et passe la ville, le thème et les couleurs', () => {
    store.set('weather', JSON.stringify({ on: true, city: { name: 'Saint-Martin d’Hères', lat: 45.17, lon: 5.76 } }))
    store.set('theme', 'dark')
    const u = widgetIntent('abc', 'https://x.fr')
    expect(u).toContain(';package=fr.leptigrp.app;')
    expect(u.split('#')[0]).not.toContain('+')
    const q = parse(u)
    expect(q.get('token')).toBe('abc'); expect(q.get('city')).toBe('Saint-Martin d’Hères'); expect(q.get('lat')).toBe('45.17')
    expect(q.get('theme')).toBe('dark'); expect(q.get('c1')).toMatch(/^#[0-9a-f]{6}$/)
  })
  it('météo désactivée : pas de ville ; mise à jour : pas de jeton', () => {
    store.set('weather', JSON.stringify({ on: false, city: { name: 'Lyon', lat: 1, lon: 2 } }))
    const q = parse(widgetIntent(null, 'https://x.fr'))
    expect(q.has('lat')).toBe(false); expect(q.has('token')).toBe(false)
  })
})
