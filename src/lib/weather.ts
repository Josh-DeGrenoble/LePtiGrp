import { useEffect, useState } from 'react'

/**
 * Météo des 7 prochains jours pour la barre des jours de l'accueil.
 * Source : Open-Meteo (gratuit, sans clé), appelé directement par le téléphone : rien ne passe par Supabase.
 * Ville choisie dans Paramètres (pas de géolocalisation), réglages et cache sur l'appareil.
 */
export type City = { name: string; detail?: string; lat: number; lon: number }
export type WeatherSettings = { on: boolean; city: City | null }
export type WxKind = 'sun' | 'part' | 'cloud' | 'storm'
export type DayWeather = { kind: WxKind; drops: 0 | 1 | 2 | 3; max: number; min: number }

const KEY = 'weather'
const CACHE = 'cache:weather'
const TTL = 3 * 3600e3
const EVENT = 'weather-change'

export function getWeatherSettings(): WeatherSettings {
  try { return { on: true, city: null, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return { on: true, city: null } }
}
export function setWeatherSettings(s: WeatherSettings) {
  localStorage.setItem(KEY, JSON.stringify(s))
  window.dispatchEvent(new Event(EVENT))
}

/** Recherche de villes (géocodage Open-Meteo, en français) */
export async function searchCities(q: string): Promise<City[]> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=fr&format=json`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Recherche impossible')
  const data = await res.json() as { results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[] }
  return (data.results ?? []).map((r) => ({
    name: r.name, detail: [r.admin1, r.country].filter(Boolean).join(', '),
    lat: Math.round(r.latitude * 100) / 100, lon: Math.round(r.longitude * 100) / 100,
  }))
}

/** Code météo WMO + pluie du jour (mm) → icône et nombre de gouttes */
export function toWeather(code: number, mm: number, max: number, min: number): DayWeather {
  const wet = (code >= 51 && code <= 67) || (code >= 71 && code <= 86)
  let kind: WxKind = code >= 95 ? 'storm' : code <= 1 ? 'sun' : code === 2 ? 'part' : 'cloud'
  let drops: DayWeather['drops'] = mm < 1 ? 0 : mm < 5 ? 1 : mm < 15 ? 2 : 3
  if (wet && !drops) drops = 1
  if (kind === 'sun' && drops) kind = 'part'  // soleil + pluie = mi-nuageux qui pleut
  if (kind === 'part' && drops >= 2) kind = 'cloud'  // grosse pluie : nuage gris moyen / foncé
  return { kind, drops, max: Math.round(max), min: Math.round(min) }
}

type Cache = { key: string; at: number; days: Record<string, DayWeather> }
const readCache = (): Cache | null => { try { return JSON.parse(localStorage.getItem(CACHE) ?? 'null') } catch { return null } }
const cityKey = (c: City) => `${c.lat},${c.lon}`

let inflight: Promise<void> | null = null
async function refresh(city: City) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}`
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto&forecast_days=7'
  const res = await fetch(url)
  if (!res.ok) return
  const d = (await res.json()).daily as { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_sum: number[] }
  const days: Record<string, DayWeather> = {}
  d.time.forEach((t, i) => { days[t] = toWeather(d.weather_code[i], d.precipitation_sum[i] ?? 0, d.temperature_2m_max[i], d.temperature_2m_min[i]) })
  localStorage.setItem(CACHE, JSON.stringify({ key: cityKey(city), at: Date.now(), days } satisfies Cache))
  window.dispatchEvent(new Event(EVENT))
}

/** Météo par jour (AAAA-MM-JJ), ou {} si désactivée / pas de ville. Rafraîchie toutes les 3 h ; hors ligne : dernier cache. */
export function useWeather(): Record<string, DayWeather> {
  const read = () => {
    const s = getWeatherSettings(), c = readCache()
    return s.on && s.city && c?.key === cityKey(s.city) ? c.days : {}
  }
  const [days, setDays] = useState(read)
  useEffect(() => {
    const update = () => {
      setDays(read())
      const s = getWeatherSettings(), c = readCache()
      if (!s.on || !s.city || !navigator.onLine || inflight) return
      if (c?.key === cityKey(s.city) && Date.now() - c.at < TTL) return
      inflight = refresh(s.city).catch(() => {}).finally(() => { inflight = null })
    }
    update()
    const onVisible = () => { if (document.visibilityState === 'visible') update() }
    window.addEventListener(EVENT, update)
    window.addEventListener('online', update)
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.removeEventListener(EVENT, update); window.removeEventListener('online', update); document.removeEventListener('visibilitychange', onVisible) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return days
}
