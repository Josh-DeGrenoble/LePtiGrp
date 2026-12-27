import { useEffect, useState } from 'react'
import { weatherStore } from './weatherStore'

/**
 * Météo des 7 prochains jours pour la barre des jours de l'accueil.
 * Source : Open-Meteo (gratuit, sans clé), appelé directement par le téléphone : rien ne passe par Supabase.
 * Ville choisie dans les réglages de la météo (pas de géolocalisation), réglages et cache sur l'appareil.
 */
export type City = { name: string; detail?: string; lat: number; lon: number }
/** city = ville affichée partout ; favs = favorites ; recent = villes déjà choisies, la dernière en premier */
export type WeatherSettings = { on: boolean; city: City | null; favs: City[]; recent: City[] }
export type WxKind = 'sun' | 'part' | 'cloud' | 'storm'
/** drops = intensité des précipitations (0 à 3) ; snow = elles tombent en neige (flocons au lieu de gouttes) ;
 *  mix = pluie et neige (mêlées, ou neige une partie de la journée seulement) : gouttes ET flocons */
export type DayWeather = { kind: WxKind; drops: 0 | 1 | 2 | 3; max: number; min: number; snow?: boolean; mix?: boolean }

const KEY = 'weather'
const SNOW_WATER = 10 / 7  // mm d'eau par cm de neige
const CACHE = 'cache:weather-v5'  // v5 : plusieurs villes ; v4 : neige / pluie et neige mieux distinguées
const TTL = 3 * 3600e3
const EVENT = 'weather-change'

export const cityKey = (c: City) => `${c.lat},${c.lon}`
const without = (list: City[], c: City) => list.filter((x) => cityKey(x) !== cityKey(c))
export const hasCity = (list: City[], c: City) => list.some((x) => cityKey(x) === cityKey(c))

export function getWeatherSettings(): WeatherSettings {
  const def: WeatherSettings = { on: true, city: null, favs: [], recent: [] }
  try { return { ...def, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return def }
}
export function setWeatherSettings(s: WeatherSettings) {
  localStorage.setItem(KEY, JSON.stringify(s))
  loadCurrent()  // tout de suite, même si aucune page ouverte n'affiche la météo
  window.dispatchEvent(new Event(EVENT))
}

/** Choisit la ville affichée ; elle passe en tête des villes déjà choisies (8 gardées) */
export const pickCity = (s: WeatherSettings, city: City): WeatherSettings =>
  ({ ...s, city, recent: [city, ...without([...(s.city && !hasCity(s.recent, s.city) ? [s.city] : []), ...s.recent], city)].slice(0, 8) })
export const toggleFav = (s: WeatherSettings, c: City): WeatherSettings =>
  hasCity(s.favs, c) ? { ...s, favs: without(s.favs, c), recent: hasCity(s.recent, c) ? s.recent : [c, ...s.recent].slice(0, 8) } : { ...s, favs: [...s.favs, c] }
export const forgetCity = (s: WeatherSettings, c: City): WeatherSettings => ({ ...s, recent: without(s.recent, c) })
/** Villes déjà choisies hors favorites (dont la ville affichée si elle n'y est pas encore) */
export const otherCities = (s: WeatherSettings) =>
  [...(s.city && !hasCity(s.recent, s.city) ? [s.city] : []), ...s.recent].filter((c) => !hasCity(s.favs, c))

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

/** Code météo WMO + précipitations du jour (mm) + neige (cm) → icône et nombre de gouttes / flocons */
export function toWeather(code: number, mm: number, max: number, min: number, snowCm = 0): DayWeather {
  const wet = (code >= 51 && code <= 67) || (code >= 71 && code <= 86)
  let kind: WxKind = code >= 95 ? 'storm' : code <= 1 ? 'sun' : code === 2 ? 'part' : 'cloud'
  let drops: DayWeather['drops'] = mm < 1 ? 0 : mm < 5 ? 1 : mm < 15 ? 2 : 3
  if (wet && !drops) drops = 1
  if (kind === 'sun' && drops) kind = 'part'  // soleil + pluie = mi-nuageux qui pleut
  if (kind === 'part' && drops >= 2) kind = 'cloud'  // grosse pluie : nuage gris moyen / foncé
  // part de l'eau tombée en neige (Open-Meteo : 7 cm de neige = 10 mm d'eau) : ≥ 75 % = neige, 20 à 75 % = pluie et neige
  const snowCode = (code >= 71 && code <= 77) || code === 85 || code === 86
  const ratio = mm > 0 ? Math.min(1, snowCm * SNOW_WATER / mm) : snowCm > 0 ? 1 : 0
  const type = !drops ? 'rain' : ratio >= 0.75 ? 'snow' : ratio >= 0.2 || (snowCode && ratio > 0) ? 'mix' : snowCode ? 'snow' : 'rain'
  return { kind, drops, max: Math.round(max), min: Math.round(min), ...(type === 'snow' ? { snow: true } : type === 'mix' ? { mix: true } : {}) }
}

async function fetchDays(key: string, signal: AbortSignal): Promise<Record<string, DayWeather>> {
  const [lat, lon] = key.split(',')
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}`
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum&timezone=auto&forecast_days=16'
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error('Météo indisponible')
  const d = (await res.json()).daily as { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_sum: number[]; snowfall_sum?: number[] }
  const days: Record<string, DayWeather> = {}
  d.time.forEach((t, i) => { days[t] = toWeather(d.weather_code[i], d.precipitation_sum[i] ?? 0, d.temperature_2m_max[i], d.temperature_2m_min[i], d.snowfall_sum?.[i] ?? 0) })
  return days
}

const changed = () => window.dispatchEvent(new Event(EVENT))
const overview = weatherStore({ cache: CACHE, ttl: TTL, keep: 12, fetch: fetchDays, changed })
/** Clé de la ville affichée, '' si météo désactivée ou pas de ville */
const currentKey = () => { const s = getWeatherSettings(); return s.on && s.city ? cityKey(s.city) : '' }
const loadCurrent = () => { const k = currentKey(); if (k) overview.load(k, () => currentKey() === k) }

/** Suit la ville affichée et ses prévisions ; recharge au retour du réseau ou de l'appli */
function useStore<T>(store: ReturnType<typeof weatherStore<T>>) {
  const [, redraw] = useState(0)
  const key = currentKey()
  useEffect(() => {
    if (!key) return
    const wanted = () => currentKey() === key
    store.load(key, wanted)
    const again = () => { if (document.visibilityState === 'visible') store.retry(key, wanted) }
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
    return () => { window.removeEventListener('online', again); document.removeEventListener('visibilitychange', again) }
  }, [key, store])
  useEffect(() => {
    const on = () => redraw((n) => n + 1)
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])
  return { key, days: key ? store.get(key) : null }
}

const NONE: Record<string, DayWeather> = {}
/** Météo par jour (AAAA-MM-JJ), ou {} si désactivée / pas de ville. Rafraîchie toutes les 3 h ; hors ligne : dernier cache. */
export const useWeather = (): Record<string, DayWeather> => useStore(overview).days ?? NONE

/** Détail d'un jour : heure par heure + infos du jour (page météo) */
/** snow = neige tombée (cm) ; snowLine = limite pluie-neige estimée (m), null si inconnue */
export type HourWeather = { time: string; temp: number; feels: number; rainPct: number; mm: number; wind: number; humidity: number; snow: number; snowLine: number | null; w: DayWeather }
export type DayDetail = {
  day: string; w: DayWeather; hours: HourWeather[]
  sunrise: string | null; sunset: string | null; uv: number | null; windMax: number | null; gustMax: number | null
  rainPctMax: number | null; mm: number; feelsMax: number | null; feelsMin: number | null
  sunshine: number | null; daylight: number | null; rainHours: number | null; windDir: number | null
  /** neige : tombée sur la ville (cm), limite pluie-neige la plus basse pendant les précipitations (m),
   *  neige estimée au-dessus de cette limite (cm), altitude de la ville (m) */
  snowCm: number; snowLine: number | null; mountainCm: number; elevation: number | null
}
const DETAIL = 'cache:weather-detail-v5'  // v5 : plusieurs villes ; v4 : neige / pluie et neige mieux distinguées
const DETAIL_TTL = 3600e3

async function fetchDetail(key: string, signal: AbortSignal): Promise<Record<string, DayDetail>> {
  const [lat, lon] = key.split(',')
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=16`
    + '&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,relative_humidity_2m,snowfall,freezing_level_height'
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_sum,'
    + 'precipitation_probability_max,sunrise,sunset,uv_index_max,wind_speed_10m_max,wind_gusts_10m_max,'
    + 'sunshine_duration,daylight_duration,precipitation_hours,wind_direction_10m_dominant,snowfall_sum'
  const res = await fetch(url, { signal })
  if (!res.ok) throw new Error('Météo indisponible')
  const j = await res.json()
  const h = j.hourly, d = j.daily
  const elevation: number | null = typeof j.elevation === 'number' ? Math.round(j.elevation) : null
  const days: Record<string, DayDetail> = {}
  ;(d.time as string[]).forEach((t, i) => {
    const hours: HourWeather[] = []
    ;(h.time as string[]).forEach((ht, k) => {
      if (!ht.startsWith(t)) return
      const mm = h.precipitation[k] ?? 0, temp = h.temperature_2m[k], snow = h.snowfall?.[k] ?? 0
      hours.push({ time: ht.slice(11, 16), temp, feels: h.apparent_temperature[k], rainPct: h.precipitation_probability[k] ?? 0, mm,
        wind: h.wind_speed_10m[k], humidity: h.relative_humidity_2m[k], snow, snowLine: snowLineOf(h.freezing_level_height?.[k]),
        w: toWeather(h.weather_code[k], mm * 6, temp, temp, snow * 6) })
    })
    // limite pluie-neige : la plus basse pendant les heures où il tombe quelque chose
    const wet = hours.filter((x) => x.mm >= 0.1 && x.snowLine != null)
    const snowLine = wet.length ? Math.min(...wet.map((x) => x.snowLine!)) : null
    // au-dessus de la limite tout tombe en neige : ~1 cm de neige fraîche par mm d'eau
    const mountainCm = Math.round(wet.reduce((s, x) => s + x.mm, 0))
    days[t] = {
      day: t, w: toWeather(d.weather_code[i], d.precipitation_sum[i] ?? 0, d.temperature_2m_max[i], d.temperature_2m_min[i], d.snowfall_sum?.[i] ?? 0), hours,
      sunrise: d.sunrise[i]?.slice(11, 16) ?? null, sunset: d.sunset[i]?.slice(11, 16) ?? null, uv: d.uv_index_max[i] ?? null,
      windMax: d.wind_speed_10m_max[i] ?? null, gustMax: d.wind_gusts_10m_max[i] ?? null, rainPctMax: d.precipitation_probability_max[i] ?? null,
      mm: d.precipitation_sum[i] ?? 0, feelsMax: d.apparent_temperature_max[i] ?? null, feelsMin: d.apparent_temperature_min[i] ?? null,
      sunshine: d.sunshine_duration?.[i] ?? null, daylight: d.daylight_duration?.[i] ?? null,
      rainHours: d.precipitation_hours?.[i] ?? null, windDir: d.wind_direction_10m_dominant?.[i] ?? null,
      snowCm: d.snowfall_sum?.[i] ?? 0, snowLine, mountainCm, elevation,
    }
  })
  return days
}

// ~75 Ko par ville : 4 villes gardées
const detail = weatherStore({ cache: DETAIL, ttl: DETAIL_TTL, keep: 4, fetch: fetchDetail, changed })
// anciens caches d'une seule ville
try { for (const k of ['cache:weather-v4', 'cache:weather-detail-v4']) localStorage.removeItem(k) } catch { /* rien */ }

/** Détail des 16 jours (cache 1 h, hors ligne : dernier cache). `error` si rien à montrer. */
export function useWeatherDetail() {
  const { key, days } = useStore(detail)
  const error = days || !key ? '' : !navigator.onLine ? 'Hors ligne : la météo détaillée reviendra avec le réseau.'
    : detail.failed(key) ? 'Météo indisponible pour le moment, nouvel essai en cours…' : ''
  return { city: key ? getWeatherSettings().city : null, days, error, retry: () => { detail.retry(key, () => currentKey() === key) } }
}

/** Limite pluie-neige ≈ isotherme 0 °C − 300 m, arrondie à 100 m */
export function snowLineOf(freezing: number | null | undefined) {
  return freezing == null ? null : Math.max(0, Math.round((freezing - 300) / 100) * 100)
}

/** Petite description en mots */
export function describe(w: DayWeather) {
  const base = { sun: 'Ensoleillé', part: 'Éclaircies', cloud: 'Nuageux', storm: 'Orageux' }[w.kind]
  return w.drops === 0 ? base : `${base}, ${(w.snow ? ['', 'quelques flocons', 'neige', 'forte neige'] : w.mix ? ['', 'gouttes et flocons', 'pluie et neige', 'forte pluie et neige']
    : ['', 'quelques gouttes', 'pluie', 'forte pluie'])[w.drops]}`
}

export type Precip = 'rain' | 'snow' | 'mix'
/** Ce qui tombe (ou tomberait, si rien n'est encore compté) à cette heure : pluie, neige ou les deux */
export function precipOf(x: Pick<HourWeather, 'w' | 'mm' | 'snow' | 'snowLine' | 'temp'>, elevation: number | null): Precip {
  if (x.mm >= 0.1 || x.snow >= 0.1) return x.w.snow ? 'snow' : x.w.mix ? 'mix' : 'rain'
  return (x.snowLine != null && elevation != null ? x.snowLine <= elevation : x.temp <= 0) ? 'snow' : 'rain'
}
/** Ensemble de plusieurs heures : une seule sorte, sinon les deux */
export const mixOf = (all: Precip[]): Precip => all.every((x) => x === 'snow') && all.length ? 'snow' : all.every((x) => x === 'rain') ? 'rain' : 'mix'
export const PRECIP_NAME: Record<Precip, string> = { rain: 'pluie', snow: 'neige', mix: 'pluie et neige' }
/** Pluie seule (mm) : total des précipitations moins l'eau tombée en neige */
export const rainMm = (mm: number, snowCm: number) => Math.max(0, mm - snowCm * SNOW_WATER)

/** « Est-ce qu'il va pleuvoir ? » en une phrase, à partir de l'heure `from` (heures à 50 % de risque ou plus) */
export function rainLine(d: Pick<DayDetail, 'hours' | 'elevation'>, from = 0) {
  const left = d.hours.map((x) => ({ h: Number(x.time.slice(0, 2)), p: x.rainPct, kind: precipOf(x, d.elevation) })).filter((x) => x.h >= from)
  const wet = left.filter((x) => x.p >= 50)
  if (!wet.length) {
    const p = Math.max(0, ...left.map((x) => x.p))
    return p >= 20 ? `Risque de ${PRECIP_NAME[mixOf(left.filter((x) => x.p >= 20).map((x) => x.kind))]} faible (${p}\u00a0%)` : 'Pas de pluie prévue'
  }
  const word = { rain: 'Pluie', snow: 'Neige', mix: 'Pluie et neige' }[mixOf(wet.map((x) => x.kind))]
  const a = wet[0].h, b = wet[wet.length - 1].h + 1, end = b === 24 ? 'minuit' : `${b}\u00a0h`
  // plus d'une heure de pause au milieu : ce ne sont pas des précipitations continues
  if (wet.some((x, i) => i > 0 && x.h - wet[i - 1].h > 2)) return `${word} par moments entre ${a}\u00a0h et ${end}`
  if (a === 0 && b === 24) return `${word} toute la journée`
  return a === from && from > 0 ? `${word} jusqu’à ${end}` : `${word} de ${a}\u00a0h à ${end}`
}
