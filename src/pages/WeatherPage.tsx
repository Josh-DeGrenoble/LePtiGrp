import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { WeatherIcon } from '../components/WeatherIcon'
import { EmptyState } from '../components/EmptyState'
import { IconSun } from '../components/Icons'
import { ymdOf } from '../lib/tools'
import { describe, rainLine, useWeatherDetail, type DayDetail } from '../lib/weather'

const NB = '\u00a0'  // espace insécable classique (Sora n'a pas l'espace fine)
const deg = (n: number) => `${Math.round(n) || 0}°`  // « || 0 » : jamais « -0° »
const num = (n: number) => n.toFixed(1).replace('.', ',')
const mm = (n: number) => `${num(n)}${NB}mm`
const cm = (n: number) => `${n < 1 ? '< 1' : Math.round(n)}${NB}cm`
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
const COLOR = { 'Température': '#e08a00', Pluie: '#3b82f6', Vent: '#0f9488' }

/** Météo détaillée : /meteo/AAAA-MM-JJ. Un jour, un thème (onglet), un seul graphique qui tient dans l'écran ;
 *  toucher ou glisser sur le graphique donne la valeur de l'heure, les infos du même thème sont dessous. */
export default function WeatherPage() {
  const { day: start = ymdOf(new Date()) } = useParams()
  const st = useLocation().state as { from?: string } | null
  const { city, days, error } = useWeatherDetail()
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
    <Screen header={<><BackButton to={st?.from ?? '/'} /><h1 className="wx-title">Météo{city && <small>{city.name}</small>}</h1><span className="icon-btn" /></>}>
      {!city ? <EmptyState icon={<IconSun size={36} />} title="Pas de ville choisie"
          text="Choisis ta ville dans les paramètres pour voir la météo."
          action={<Link to="/settings" className="btn primary">Paramètres</Link>} />
        : <>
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

          {error && !days && <p className="empty">{error}</p>}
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

/** Grand chiffre au-dessus du graphique : l'heure touchée, sinon maintenant (aujourd'hui), sinon la journée */
function Readout({ d, tab, at, picked }: { d: DayDetail; tab: Tab; at: number | null; picked: boolean }) {
  const h = at != null ? d.hours[at] : undefined
  let big: string, sub: string
  if (tab === 'Soleil') [big, sub] = d.sunshine != null ? [dur(d.sunshine), 'de soleil'] : ['–', '']
  else if (tab === 'Température') [big, sub] = h ? [deg(h.temp), `ressenti ${deg(h.feels)}`] : [deg(d.w.max), `min ${deg(d.w.min)}`]
  else if (tab === 'Pluie') [big, sub] = h ? [`${h.rainPct}${NB}%`, h.mm >= 0.1 ? (h.snow >= 0.1 ? `${num(h.snow)}${NB}cm de neige` : mm(h.mm)) : 'de risque'] : [`${d.rainPctMax ?? 0}${NB}%`, 'de risque max']
  else [big, sub] = h ? [kmh(h.wind), ''] : [d.windMax != null ? kmh(d.windMax) : '–', 'au plus fort']
  const when = tab === 'Soleil' ? '' : !h ? 'sur la journée' : picked ? `${hourOf(h.time)}${NB}h` : 'maintenant'
  return <div className="wx-read"><b>{big}</b><span>{sub}</span><em>{when}</em></div>
}

/** Infos du jour rangées par onglet */
function infos(d: DayDetail, tab: Tab): [string, string][] {
  const out: [string, string][] = []
  if (tab === 'Température') {
    out.push(['Max et min', `${deg(d.w.max)} / ${deg(d.w.min)}`])
    if (d.feelsMax != null && d.feelsMin != null) out.push(['Ressenti', `${deg(d.feelsMax)} / ${deg(d.feelsMin)}`])
    out.push(['Ciel', describe(d.w)])
  } else if (tab === 'Pluie') {
    out.push(['Quantité', d.mm >= 0.1 ? mm(d.mm) : 'Aucune'])
    if (d.rainPctMax != null) out.push(['Risque maximum', `${d.rainPctMax}${NB}%`])
    if (d.rainHours) out.push(['Durée', `${Math.round(d.rainHours)}${NB}h`])
    // neige : seulement s'il neige en ville ou si la limite descend sous 2 500 m pendant les précipitations
    if (d.snowLine != null && (d.snowCm >= 0.5 || d.snowLine <= 2500)) {
      const above = Math.max(d.mountainCm, Math.round(d.snowCm)), elev = d.elevation ?? 0
      out.push(['Limite pluie-neige', alt(d.snowLine)], ['Neige au-dessus', above >= 1 ? `≈${NB}${cm(above)}` : 'Quelques flocons'],
        [`En ville${d.elevation != null ? ` (${alt(d.elevation)})` : ''}`, d.snowCm >= 0.5 ? `${cm(d.snowCm)} de neige` : d.snowLine > elev + 200 ? 'Pluie' : 'Quelques flocons'])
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
  const top = 28, bot = tab === 'Température' ? 118 : 158
  const x = (i: number) => ((i + 0.5) * W) / n
  const y = (t: number) => bot - ((t - lo) / (hi - lo)) * (bot - top)
  const line = v.map((t, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(t).toFixed(1)}`).join(' ')
  const color = COLOR[tab]
  const touch = (e: React.PointerEvent) => {
    if (e.type === 'pointermove' && !e.buttons) return
    const r = e.currentTarget.getBoundingClientRect()
    onPick(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n))))
  }
  return (
    <svg className="wx-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${tab} heure par heure`} onPointerDown={touch} onPointerMove={touch}>
      {at != null && <line x1={x(at)} x2={x(at)} y1={12} y2={bot} className="wx-cursor" />}
      {tab === 'Pluie'
        ? v.map((t, i) => <rect key={i} x={x(i) - 5.5} width={11} rx={3} y={Math.min(y(t), bot - 2)} height={Math.max(2, bot - y(t))} fill={color} opacity={at === i ? 1 : t < 20 ? 0.3 : 0.65} />)
        : <>
          <path d={`${line} L${x(n - 1)} ${bot + 6} L${x(0)} ${bot + 6} Z`} fill={color} opacity={0.12} />
          <path d={line} fill="none" stroke={color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
        </>}
      {d.hours.map((p, i) => i % 3 === 1 && <g key={i}>
        {(tab !== 'Pluie' || v[i] >= 20) && (at == null || Math.abs(at - i) > 1) && <text x={x(i)} y={y(v[i]) - 10} className="wx-val">{tab === 'Température' ? deg(v[i]) : Math.round(v[i])}</text>}
        {tab === 'Température' && <g transform={`translate(${x(i) - 13} 130)`}><WeatherIcon w={p.w} size={26} /></g>}
        <text x={x(i)} y={H - 8} className="wx-lbl">{hourOf(p.time)} h</text>
      </g>)}
      {at != null && at < n && tab !== 'Pluie' && <circle cx={x(at)} cy={y(v[at])} r={6} fill={color} className="wx-dot" />}
    </svg>
  )
}

/** Course du soleil : lever, coucher et position actuelle (aujourd'hui, entre les deux) */
function SunArc({ d, today }: { d: DayDetail; today: boolean }) {
  if (!d.sunrise || !d.sunset) return null
  const mins = (t: string) => hourOf(t) * 60 + Number(t.slice(3, 5)), a = mins(d.sunrise), b = mins(d.sunset)
  const date = new Date(), k = today ? Math.min(1, Math.max(0, (date.getHours() * 60 + date.getMinutes() - a) / Math.max(1, b - a))) : 1
  const at = (t: number): [number, number] => [40 + 260 * t, 140 - Math.sin(t * Math.PI) * 105]
  const arc = (to: number) => Array.from({ length: 41 }, (_, i) => at((i / 40) * to)).map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const [sx, sy] = at(today ? k : 0.5)
  return (
    <svg className="wx-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Lever ${hm(d.sunrise)}, coucher ${hm(d.sunset)}`}>
      <path d={arc(1)} className="wx-arc" />
      {k > 0 && <path d={arc(k)} fill="none" stroke="#f59e0b" strokeWidth={3} strokeLinecap="round" />}
      <line x1={14} x2={326} y1={140} y2={140} className="wx-horizon" />
      {(!today || (k > 0 && k < 1)) && <circle cx={sx} cy={sy} r={12} fill="#fbbf24" className="wx-dot" />}
      <text x={40} y={162} className="wx-val">{hm(d.sunrise)}</text><text x={40} y={179} className="wx-lbl">lever</text>
      <text x={300} y={162} className="wx-val">{hm(d.sunset)}</text><text x={300} y={179} className="wx-lbl">coucher</text>
    </svg>
  )
}
