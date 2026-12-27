import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { WeatherIcon } from '../components/WeatherIcon'
import { HeaderMenu } from '../components/HeaderMenu'
import { EmptyState } from '../components/EmptyState'
import { IconGear, IconSun } from '../components/Icons'
import { ymdOf } from '../lib/tools'
import { cityKey, describe, getWeatherSettings, hasCity, mixOf, pickCity, setWeatherSettings, PRECIP_NAME, precipOf, rainLine, rainMm, useWeatherDetail, type DayDetail, type Precip, type WxKind } from '../lib/weather'

const NB = '\u00a0'  // espace insécable classique (Sora n'a pas l'espace fine)
const deg = (n: number) => `${Math.round(n) || 0}°`  // « || 0 » : jamais « -0° »
const num = (n: number) => n.toFixed(1).replace('.', ',')
const mm = (n: number) => `${num(n)}${NB}mm`
const cm = (n: number) => `${n < 10 ? num(n) : Math.round(n)}${NB}cm`
const alt = (n: number) => `${n.toLocaleString('fr-FR').replace(/\s/g, NB)}${NB}m`
const kmh = (n: number) => `${Math.round(n)}${NB}km/h`
const hourOf = (t: string) => Number(t.slice(0, 2))
const hm = (t: string) => `${hourOf(t)}${NB}h${NB}${t.slice(3, 5)}`
const dur = (s: number) => { const m = Math.round(s / 60); return `${Math.floor(m / 60)}${NB}h${NB}${String(m % 60).padStart(2, '0')}` }
const uvLabel = (u: number) => u < 3 ? 'faible' : u < 6 ? 'modéré' : u < 8 ? 'fort' : u < 11 ? 'très fort' : 'extrême'
const DIRS = ['du nord', 'du nord-est', 'de l’est', 'du sud-est', 'du sud', 'du sud-ouest', 'de l’ouest', 'du nord-ouest']
const dirLabel = (d: number) => DIRS[Math.round(d / 45) % 8]
const dateOf = (d: string) => new Date(`${d}T12:00:00`)

const TABS = ['Température', 'Pluie', 'Vent', 'Soleil'] as const
type Tab = typeof TABS[number]
const SNOW = '#22c1d6'
// courbe du soleil : couleur du ciel à chaque heure
const SKY: Record<WxKind, string> = { sun: '#f59e0b', part: '#fcd34d', cloud: '#94a3b8', storm: '#64748b' }
const COLOR = { 'Température': '#e08a00', Pluie: '#3b82f6', Vent: '#0f9488' }

/** Météo détaillée : /meteo/AAAA-MM-JJ. Un jour, un thème (onglet), un seul graphique qui tient dans l'écran ;
 *  toucher ou glisser sur le graphique donne la valeur de l'heure, les infos du même thème sont dessous. */
export default function WeatherPage() {
  const { day: start = ymdOf(new Date()) } = useParams()
  const st = useLocation().state as { from?: string } | null
  const { city, days, error, retry } = useWeatherDetail()
  const nav = useNavigate(), { pathname } = useLocation()
  const settings = getWeatherSettings()
  // favorites en haut ; la ville affichée s'y ajoute si elle n'en est pas une
  const cities = !city || !settings.favs.length ? [] : hasCity(settings.favs, city) ? settings.favs : [city, ...settings.favs]
  const [day, setDay] = useState(start)
  const [tab, setTab] = useState<Tab>('Température')
  const [pick, setPick] = useState<number | null>(null)  // heure touchée sur le graphique
  const today = ymdOf(new Date())
  const list = useMemo(() => Object.keys(days ?? {}).sort().filter((d) => d >= today), [days, today])
  const cur = list.includes(day) ? day : list[0] ?? day  // jour passé ou hors prévisions : premier jour connu
  const sel = days?.[cur] ?? null
  const hour = new Date().getHours(), i = sel && cur === today ? sel.hours.findIndex((x) => hourOf(x.time) === hour) : -1
  const now = i >= 0 ? i : null  // position de l'heure actuelle dans le jour affiché (aujourd'hui seulement)
  const rain = sel && rainLine(sel, now != null ? hour : 0)

  // jours en haut : le jour choisi reste visible
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = strip.current, el = box?.querySelector<HTMLElement>('.wx-day.on')
    if (!box || !el) return
    const l = el.offsetLeft - box.offsetLeft, r = l + el.offsetWidth
    if (l < box.scrollLeft) box.scrollTo({ left: l, behavior: 'smooth' })
    else if (r > box.scrollLeft + box.clientWidth) box.scrollTo({ left: r - box.clientWidth, behavior: 'smooth' })
  }, [cur, list.length])

  const fallback = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return ymdOf(d) })
  return (
    <Screen header={<><BackButton to={st?.from ?? '/'} /><h1 className="wx-title">Météo{city && <small>{city.name}</small>}</h1>
      <button className="icon-btn" aria-label="Réglages météo" onClick={() => nav('/meteo/reglages', { state: { from: pathname } })}><IconGear size={22} /></button><HeaderMenu /></>}>
      {!city ? <EmptyState icon={<IconSun size={36} />} title={settings.on ? 'Pas de ville choisie' : 'Météo désactivée'}
          text={settings.on ? 'Choisis ta ville pour voir la météo.' : 'Réactive-la dans les réglages de la météo.'}
          action={<Link to="/meteo/reglages" state={{ from: pathname }} className="btn primary">{settings.on ? 'Choisir une ville' : 'Réglages météo'}</Link>} />
        : <>
          {cities.length > 1 && <div className="wx-cities">
            {cities.map((c) => { const on = cityKey(c) === cityKey(city); return <button key={cityKey(c)} className={`pref-chip${on ? ' on' : ''}`} aria-pressed={on}
              onClick={() => { setPick(null); setWeatherSettings(pickCity(settings, c)) }}>{c.name}</button> })}
          </div>}
          <div className="wx-days" ref={strip}>
            {(list.length ? list : fallback).map((d) => {
              const w = days?.[d]?.w
              return <button key={d} className={`wx-day${d === cur ? ' on' : ''}`} onClick={() => { setDay(d); setPick(null) }} aria-pressed={d === cur}
                aria-label={dateOf(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}>
                <small>{d === today ? 'Auj.' : dateOf(d).toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')}</small>
                <span className="wx-day-ic">{w ? <WeatherIcon w={w} size={30} /> : <i className="sk" />}</span>
                <b>{w ? deg(w.max) : NB}</b>
              </button>
            })}
          </div>

          {error && !days && <div className="empty"><p>{error}</p><button className="btn primary" onClick={retry}>Réessayer</button></div>}
          {!error && !days && <div className="wx-sk"><span className="sk" /><span className="sk" /></div>}
          {sel && <>
            <div className="wx-head">
              <WeatherIcon w={sel.w} size={52} />
              <div><b>{cur === today ? 'Aujourd’hui' : dateOf(cur).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</b><span>{rain}</span></div>
            </div>
            <div className="wx-tabs" role="tablist">
              {TABS.map((t) => <button key={t} role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}
            </div>
            <section className="card wx-card" role="tabpanel" aria-label={tab}>
              <Readout d={sel} tab={tab} at={pick ?? now} picked={pick != null} />
              {tab === 'Soleil' ? <SunArc d={sel} today={cur === today} />
                : sel.hours.length > 1 && <Chart d={sel} tab={tab} at={pick ?? now} onPick={setPick} />}
            </section>
            <dl className="wx-info">{infos(sel, tab).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </>}
          <p className="wx-source">
            <a href={`https://www.windy.com/?${city.lat},${city.lon},10`} target="_blank" rel="noreferrer">Voir la météo de {city.name} sur Windy</a>
            <br />Données : Open-Meteo
          </p>
        </>}
    </Screen>
  )
}

/** « 4,8 mm de pluie, 2,1 cm de neige » : seulement ce qui tombe */
function amounts(total: number, snowCm: number) {
  const rain = rainMm(total, snowCm)
  return [rain >= 0.1 ? `${mm(rain)} de pluie` : '', snowCm >= 0.1 ? `${cm(snowCm)} de neige` : ''].filter(Boolean).join(' + ') || 'Rien de mesurable'
}
/** Ce qui risque de tomber dans la journée : les heures à 20 % ou plus (sinon toutes celles au risque le plus haut) */
function dayPrecip(d: DayDetail): Precip {
  const max = Math.max(0, ...d.hours.map((x) => x.rainPct))
  return mixOf(d.hours.filter((x) => x.rainPct >= Math.min(20, max)).map((x) => precipOf(x, d.elevation)))
}

/** Grand chiffre au-dessus du graphique : l'heure touchée, sinon maintenant (aujourd'hui), sinon la journée */
function Readout({ d, tab, at, picked }: { d: DayDetail; tab: Tab; at: number | null; picked: boolean }) {
  const h = at != null ? d.hours[at] : undefined
  let big: string, sub: string
  if (tab === 'Soleil') [big, sub] = d.sunshine != null ? [dur(d.sunshine), 'de soleil'] : ['–', '']
  else if (tab === 'Température') [big, sub] = h ? [deg(h.temp), `ressenti ${deg(h.feels)}`] : [deg(d.w.max), `min ${deg(d.w.min)}`]
  else if (tab === 'Pluie') [big, sub] = [`${h ? h.rainPct : d.rainPctMax ?? 0}${NB}%`, `risque de ${PRECIP_NAME[h ? precipOf(h, d.elevation) : dayPrecip(d)]}`]
  else [big, sub] = h ? [kmh(h.wind), ''] : [d.windMax != null ? kmh(d.windMax) : '–', 'au plus fort']
  const when = tab === 'Soleil' ? '' : !h ? (tab === 'Pluie' ? 'max' : 'sur la journée') : picked ? `${hourOf(h.time)}${NB}h` : 'maintenant'
  return <>
    <div className="wx-read"><b>{big}</b><span>{sub}</span><em>{when}</em></div>
    {tab === 'Pluie' && <div className="wx-amount">{h ? amounts(h.mm, h.snow) : amounts(d.mm, d.snowCm)}</div>}
  </>
}

/** Infos du jour rangées par onglet */
function infos(d: DayDetail, tab: Tab): [string, string][] {
  const out: [string, string][] = []
  if (tab === 'Température') {
    out.push(['Max et min', `${deg(d.w.max)} / ${deg(d.w.min)}`])
    if (d.feelsMax != null && d.feelsMin != null) out.push(['Ressenti', `${deg(d.feelsMax)} / ${deg(d.feelsMin)}`])
    out.push(['Ciel', describe(d.w)])
  } else if (tab === 'Pluie') {
    const rain = rainMm(d.mm, d.snowCm)
    out.push(['Quantité de pluie', rain >= 0.1 ? mm(rain) : 'Aucune'], ['Quantité de neige', d.snowCm >= 0.1 ? cm(d.snowCm) : 'Aucune'])
    if (d.rainPctMax != null) out.push(['Risque maximum', `${d.rainPctMax}${NB}%, ${PRECIP_NAME[dayPrecip(d)]}`])
    if (d.rainHours) out.push(['Durée', `${Math.round(d.rainHours)}${NB}h`])
    // neige : seulement s'il neige en ville ou si la limite descend sous 2 500 m pendant les précipitations
    if (d.snowLine != null && (d.snowCm >= 0.5 || d.snowLine <= 2500)) {
      const above = Math.max(d.mountainCm, Math.round(d.snowCm))
      out.push(['Limite pluie-neige', alt(d.snowLine)], ['Neige au-dessus', above >= 1 ? `≈${NB}${above}${NB}cm` : 'Quelques flocons'])
    }
    if (d.hours.length) out.push(['Humidité moyenne', `${Math.round(d.hours.reduce((s, x) => s + x.humidity, 0) / d.hours.length)}${NB}%`])
  } else if (tab === 'Vent') {
    if (d.windMax != null) out.push(['Vent maximum', kmh(d.windMax)])
    if (d.gustMax != null) out.push(['Rafales', kmh(d.gustMax)])
    if (d.windDir != null) out.push(['Direction', dirLabel(d.windDir)])
  } else {
    if (d.sunshine != null && d.daylight) out.push(['Ensoleillement', `${Math.round((d.sunshine / d.daylight) * 100)}${NB}% de la journée`])
    if (d.daylight != null) out.push(['Durée du jour', dur(d.daylight)])
    if (d.uv != null) out.push(['Indice UV', `${Math.round(d.uv)}, ${uvLabel(d.uv)}`])
  }
  return out
}

const W = 340, H = 190  // viewBox des dessins (largeur utile à 390 px)

/** Les heures du jour sur toute la largeur : courbe (température, vent) ou barres (pluie), valeur écrite toutes les 3 h */
function Chart({ d, tab, at, onPick }: { d: DayDetail; tab: Exclude<Tab, 'Soleil'>; at: number | null; onPick: (i: number) => void }) {
  const n = d.hours.length  // 23 ou 25 les jours de changement d'heure
  const v = d.hours.map((x) => tab === 'Température' ? x.temp : tab === 'Pluie' ? x.rainPct : x.wind)
  const min = Math.min(...v), max = Math.max(...v), mid = (min + max) / 2, half = Math.max(6, max - min) / 2
  const [lo, hi] = tab === 'Température' ? [mid - half, mid + half] : tab === 'Pluie' ? [0, 100] : [0, Math.max(30, max)]
  const icons = tab !== 'Vent'
  const top = 28, bot = icons ? 118 : 158
  const x = (i: number) => ((i + 0.5) * W) / n
  const y = (t: number) => bot - ((t - lo) / (hi - lo)) * (bot - top)
  const line = v.map((t, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(t).toFixed(1)}`).join(' ')
  const color = COLOR[tab]
  const kinds = d.hours.map((p) => precipOf(p, d.elevation))
  const touch = (e: React.PointerEvent) => {
    if (e.type === 'pointermove' && !e.buttons) return
    const r = e.currentTarget.getBoundingClientRect()
    onPick(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n))))
  }
  const chart = (
    <svg className="wx-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${tab} heure par heure`} onPointerDown={touch} onPointerMove={touch}>
      {at != null && <line x1={x(at)} x2={x(at)} y1={12} y2={bot} className="wx-cursor" />}
      {tab === 'Pluie'
        ? <>
          <defs><linearGradient id="wx-mix"><stop offset=".5" stopColor={color} /><stop offset=".5" stopColor={SNOW} /></linearGradient></defs>
          {v.map((t, i) => <rect key={i} x={x(i) - 5.5} width={11} rx={3} y={Math.min(y(t), bot - 2)} height={Math.max(2, bot - y(t))}
            fill={kinds[i] === 'snow' ? SNOW : kinds[i] === 'mix' ? 'url(#wx-mix)' : color} opacity={at === i ? 1 : t < 20 ? 0.3 : 0.75} />)}
        </>
        : <>
          <path d={`${line} L${x(n - 1)} ${bot + 6} L${x(0)} ${bot + 6} Z`} fill={color} opacity={0.12} />
          <path d={line} fill="none" stroke={color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
        </>}
      {d.hours.map((p, i) => i % 3 === 1 && <g key={i}>
        {(tab !== 'Pluie' || v[i] >= 20) && (at == null || Math.abs(at - i) > 1) && <text x={x(i)} y={y(v[i]) - 10} className="wx-val">{tab === 'Température' ? deg(v[i]) : Math.round(v[i])}</text>}
        {icons && <g transform={`translate(${x(i) - 13} 130)`}><WeatherIcon w={p.w} size={26} /></g>}
        <text x={x(i)} y={H - 8} className="wx-lbl">{hourOf(p.time)} h</text>
      </g>)}
      {at != null && at < n && tab !== 'Pluie' && <circle cx={x(at)} cy={y(v[at])} r={6} fill={color} className="wx-dot" />}
    </svg>
  )
  // légende seulement quand il y a de la neige : sinon toutes les barres sont de la pluie
  const snowy = tab === 'Pluie' && kinds.some((k, i) => k !== 'rain' && v[i] >= 20)
  return <>{chart}{snowy && <div className="wx-key"><span><i style={{ background: color }} />Pluie</span><span><i style={{ background: SNOW }} />Neige</span></div>}</>
}

/** Course du soleil : la courbe prend la couleur du ciel à chaque heure (orange = soleil, jaune = éclaircies, gris = nuages),
 *  mêmes icônes que la température dessous ; soleil à sa place actuelle (aujourd'hui, entre lever et coucher) */
function SunArc({ d, today }: { d: DayDetail; today: boolean }) {
  if (!d.sunrise || !d.sunset) return null
  const mins = (t: string) => hourOf(t) * 60 + Number(t.slice(3, 5)), a = mins(d.sunrise), b = mins(d.sunset)
  if (b <= a) return null
  const R = 108, X0 = 24, LEN = W - 2 * X0  // horizon, début et longueur de la courbe
  const pos = (m: number) => (m - a) / (b - a)
  const at = (t: number): [number, number] => [X0 + LEN * t, R - Math.sin(t * Math.PI) * 88]
  const path = (from: number, to: number) => Array.from({ length: 9 }, (_, i) => at(from + ((to - from) * i) / 8)).map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  // un tronçon par heure de jour, coupé au lever et au coucher
  const parts = d.hours.map((x) => ({ x, h: hourOf(x.time), from: Math.max(a, hourOf(x.time) * 60), to: Math.min(b, hourOf(x.time) * 60 + 60) })).filter((p) => p.to > p.from)
  const step = Math.max(1, Math.ceil(38 / (LEN * 60 / (b - a))))  // assez de place entre deux icônes
  const marks = parts.filter((p) => { const x = at(pos(p.h * 60 + 30))[0]; return p.h % step === 0 && x >= 14 && x <= W - 14 })
  const date = new Date(), k = pos(date.getHours() * 60 + date.getMinutes()), [sx, sy] = at(k)
  return <>
    <svg className="wx-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Lever ${hm(d.sunrise)}, coucher ${hm(d.sunset)}`}>
      <line x1={8} x2={W - 8} y1={R} y2={R} className="wx-horizon" />
      {parts.map((p) => <path key={p.h} d={path(pos(p.from), pos(p.to))} fill="none" stroke={SKY[p.x.w.kind]} strokeWidth={8} />)}
      {today && k > 0 && k < 1 && <circle cx={sx} cy={sy} r={11} fill="#fbbf24" className="wx-dot" />}
      <text x={8} y={126} className="wx-val start">{hm(d.sunrise)}</text>
      <text x={W - 8} y={126} className="wx-val end">{hm(d.sunset)}</text>
      {marks.map((p) => { const x = at(pos(p.h * 60 + 30))[0]; return <g key={p.h}>
        <g transform={`translate(${x - 13} 136)`}><WeatherIcon w={p.x.w} size={26} /></g>
        <text x={x} y={H - 8} className="wx-lbl">{p.h} h</text>
      </g> })}
    </svg>
    <div className="wx-key"><span><i style={{ background: SKY.sun }} />Soleil</span><span><i style={{ background: SKY.part }} />Éclaircies</span><span><i style={{ background: SKY.cloud }} />Nuages</span></div>
  </>
}
