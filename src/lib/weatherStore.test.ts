import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { weatherStore } from './weatherStore'
import { otherCities, pickCity, toggleFav, type City, type WeatherSettings } from './weather'

const always = () => true
const make = (fetch: (key: string, signal: AbortSignal) => Promise<string>) => weatherStore({ cache: 'cache:t', ttl: 1e6, keep: 2, fetch, changed: () => {} })
/** demande qui ne répond jamais : ne finit que si on l'abandonne */
const hang = (signal: AbortSignal) => new Promise<string>((_, ko) => signal.addEventListener('abort', () => ko(new Error('abandon'))))

beforeEach(() => { localStorage.clear(); vi.useFakeTimers() })
afterEach(() => vi.useRealTimers())

describe('prévisions par ville', () => {
  it('changer de ville pendant une demande bloquée charge tout de suite la nouvelle', async () => {
    const st = make((k, s) => k === 'A' ? hang(s) : Promise.resolve('beau'))
    st.load('A', always)
    await st.load('B', always)
    expect(st.get('B')).toBe('beau')
  })
  it('une demande sans réponse est abandonnée puis réessayée toute seule', async () => {
    let n = 0
    const st = make((_, s) => ++n === 1 ? hang(s) : Promise.resolve('pluie'))
    st.load('A', always)
    await vi.advanceTimersByTimeAsync(12e3)
    expect(st.failed('A')).toBe(true)
    await vi.advanceTimersByTimeAsync(2e3)
    expect([st.get('A'), st.failed('A')]).toEqual(['pluie', false])
  })
  it('ne réessaie pas une ville quittée entre-temps', async () => {
    const fetch = vi.fn(() => Promise.reject(new Error('429')))
    await make(fetch).load('A', () => false)
    await vi.advanceTimersByTimeAsync(3e5)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('garde les dernières villes, et fonctionne même si le stockage est plein', async () => {
    const st = make((k) => Promise.resolve(k))
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('plein') })
    for (const k of ['A', 'B', 'C']) { await st.load(k, always); vi.advanceTimersByTime(10) }
    full.mockRestore()
    expect([st.get('A'), st.get('B'), st.get('C')]).toEqual([null, 'B', 'C'])
  })
})

describe('villes favorites et déjà choisies', () => {
  const city = (name: string, lat: number): City => ({ name, lat, lon: 1 })
  const a = city('A', 1), b = city('B', 2)
  const old: WeatherSettings = { on: true, city: a, favs: [], recent: [] }  // réglage d'avant : une seule ville
  it("garde l'ancienne ville quand on en choisit une autre", () => {
    expect(otherCities(old)).toEqual([a])
    expect(pickCity(old, b).recent).toEqual([b, a])
    expect(pickCity(pickCity(old, b), a).recent).toEqual([a, b])
  })
  it('une favorite quitte la liste des villes déjà choisies, et y revient', () => {
    const fav = toggleFav(pickCity(old, b), a)
    expect([fav.favs, otherCities(fav)]).toEqual([[a], [b]])
    expect(otherCities(toggleFav(fav, a))).toEqual([b, a])
  })
})
