import { useEffect, useState } from 'react'

/**
 * Météo des 7 prochains jours pour la barre des jours de l'accueil.
 * Source : Open-Meteo (gratuit, sans clé), appelé directement par le téléphone : rien ne passe par Supabase.
 * Ville choisie dans Paramètres (pas de géolocalisation), réglages et cache sur l'appareil.
 */
export type City = { name: string; detail?: string; lat: number; lon: number }
export type WeatherSettings = { on: boolean; city: City | null }
export type WxKind = 'sun' | 'part' | 'cloud' | 'storm'
/** drops = intensité des précipitations (0 à 3) ; snow = elles tombent en neige (flocons au lieu de gouttes) ;
 *  mix = pluie et neige (mêlées, ou neige une partie de la journée seulement) : gouttes ET flocons */
export type DayWeather = { kind: WxKind; drops: 0 | 1 | 2 | 3; max: number; min: number; snow?: boolean; mix?: boolean }

const KEY = 'weather'
const CACHE = 'cache:weather-v3'  // v3 : + neige ; v2 : 16 jours (avant 7)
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

/** Code météo WMO + précipitations du jour (mm) + neige (cm) → icône et nombre de gouttes / flocons */
export function toWeather(code: number, mm: number, max: number, min: number, snowCm = 0): DayWeather {
  const wet = (code >= 51 && code <= 67) || (code >= 71 && code <= 86)
  let kind: WxKind = code >= 95 ? 'storm' : code <= 1 ? 'sun' : code === 2 ? 'part' : 'cloud'
  let drops: DayWeather['drops'] = mm < 1 ? 0 : mm < 5 ? 1 : mm < 15 ? 2 : 3
  if (wet && !drops) drops = 1
  if (kind === 'sun' && drops) kind = 'part'  // soleil + pluie = mi-nuageux qui pleut
  if (kind === 'part' && drops >= 2) kind = 'cloud'  // grosse pluie : nuage gris moyen / foncé
  // part de l'eau tombée en neige (1 cm de neige ≈ 0,7 mm d'eau) : ≥ 75 % = neige, 20 à 75 % = pluie et neige
  const snowCode = (code >= 71 && code <= 77) || code === 85 || code === 86
  const ratio = mm > 0 ? Math.min(1, (snowCm * 0.7) / mm) : snowCm > 0 ? 1 : 0
  const type = !drops ? 'rain' : ratio >= 0.75 ? 'snow' : ratio >= 0.2 || (snowCode && ratio > 0) ? 'mix' : snowCode ? 'snow' : 'rain'
  return { kind, drops, max: Math.round(max), min: Math.round(min), ...(type === 'snow' ? { snow: true } : type === 'mix' ? { mix: true } : {}) }
}

type Cache = { key: string; at: number; days: Record<string, DayWeather> }
const readCache = (): Cache | null => { try { return JSON.parse(localStorage.getItem(CACHE) ?? 'null') } catch { return null } }
const cityKey = (c: City) => `${c.lat},${c.lon}`

let inflight: Promise<void> | null = null
async function refresh(city: City) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}`
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum&timezone=auto&forecast_days=16'
  const res = await fetch(url)
  if (!res.ok) return
  const d = (await res.json()).daily as { time: string[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_sum: number[]; snowfall_sum?: number[] }
  const days: Record<string, DayWeather> = {}
  d.time.forEach((t, i) => { days[t] = toWeather(d.weather_code[i], d.precipitation_sum[i] ?? 0, d.temperature_2m_max[i], d.temperature_2m_min[i], d.snowfall_sum?.[i] ?? 0) })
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
type DetailCache = { key: string; at: number; days: Record<string, DayDetail> }
const DETAIL = 'cache:weather-detail-v3'  // v3 : + neige
const DETAIL_TTL = 3600e3

async function fetchDetail(city: City): Promise<Record<string, DayDetail>> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${city.lat}&longitude=${city.lon}&timezone=auto&forecast_days=16`
    + '&hourly=temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,relative_humidity_2m,snowfall,freezing_level_height'
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_sum,'
    + 'precipitation_probability_max,sunrise,sunset,uv_index_max,wind_speed_10m_max,wind_gusts_10m_max,'
    + 'sunshine_duration,daylight_duration,precipitation_hours,wind_direction_10m_dominant,snowfall_sum'
  const res = await fetch(url)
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

/** Détail des 16 jours (cache 1 h, hors ligne : dernier cache). `error` si rien à montrer. */
export function useWeatherDetail() {
  const s = getWeatherSettings()
  const key = s.city ? cityKey(s.city) : ''
  const read = (): DetailCache | null => { try { const c = JSON.parse(localStorage.getItem(DETAIL) ?? 'null') as DetailCache | null; return c?.key === key ? c : null } catch { return null } }
  const [data, setData] = useState(() => read()?.days ?? null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!s.city) return
    const c = read()
    if (c && Date.now() - c.at < DETAIL_TTL) return
    if (!navigator.onLine) { if (!c) setError('Hors ligne : la météo détaillée reviendra avec le réseau.'); return }
    fetchDetail(s.city).then((days) => { localStorage.setItem(DETAIL, JSON.stringify({ key, at: Date.now(), days })); setData(days); setError('') })
      .catch(() => { if (!c) setError('Météo indisponible pour le moment.') })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return { city: s.on ? s.city : null, days: data, error }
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

/** « Est-ce qu'il va pleuvoir ? » en une phrase, à partir de l'heure `from` (heures à 50 % de risque ou plus) */
export function rainLine(d: Pick<DayDetail, 'w' | 'hours'>, from = 0) {
  const left = d.hours.map((x) => ({ h: Number(x.time.slice(0, 2)), p: x.rainPct })).filter((x) => x.h >= from)
  const wet = left.filter((x) => x.p >= 50).map((x) => x.h)
  if (!wet.length) {
    const p = Math.max(0, ...left.map((x) => x.p))
    return p >= 20 ? `Risque de pluie faible (${p}\u00a0%)` : 'Pas de pluie prévue'
  }
  const word = d.w.snow ? 'Neige' : d.w.mix ? 'Pluie et neige' : 'Pluie'
  const a = wet[0], b = wet[wet.length - 1] + 1, end = b === 24 ? 'minuit' : `${b}\u00a0h`
  // plus d'une heure de pause au milieu : ce ne sont pas des précipitations continues
  if (wet.some((h, i) => i > 0 && h - wet[i - 1] > 2)) return `${word} par moments entre ${a}\u00a0h et ${end}`
  if (a === 0 && b === 24) return `${word} toute la journée`
  return a === from && from > 0 ? `${word} jusqu’à ${end}` : `${word} de ${a}\u00a0h à ${end}`
}
