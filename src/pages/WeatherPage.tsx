import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { WeatherIcon } from '../components/WeatherIcon'
import { EmptyState } from '../components/EmptyState'
import { IconSun } from '../components/Icons'
import { ymdOf } from '../lib/tools'
import { describe, useWeatherDetail, type DayDetail, type HourWeather } from '../lib/weather'

const TEMP = '#f59e0b'
const RAIN = '#3b82f6'
const h = (t: string) => `${Number(t.slice(0, 2))}h`
const uvLabel = (u: number) => u < 3 ? 'faible' : u < 6 ? 'modéré' : u < 8 ? 'fort' : u < 11 ? 'très fort' : 'extrême'

/** Météo détaillée d'un jour : /meteo/AAAA-MM-JJ (appui long sur un jour de l'accueil, ou bouton du calendrier) */
export default function WeatherPage() {
  const { day = ymdOf(new Date()) } = useParams()
  const nav = useNavigate()
  const st = useLocation().state as { from?: string } | null
  const { city, days, error } = useWeatherDetail()
  const list = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return ymdOf(d) })
  const sel = days?.[day] ?? null
  const today = list[0]
  const nowIdx = day === today ? new Date().getHours() : -1
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => setHover(null), [day])
  const go = (d: string) => nav(`/meteo/${d}`, { replace: true, state: st })

  return (
    <Screen header={<><BackButton to={st?.from ?? '/'} /><h1 className="wx-title">Météo{city && <small>{city.name}</small>}</h1><span className="icon-btn" /></>}>
      {!city ? <EmptyState icon={<IconSun size={36} />} title="Pas de ville choisie"
          text="Choisis ta ville dans les paramètres pour voir la météo."
          action={<Link to="/settings" className="btn primary">Paramètres</Link>} />
        : <>
          <div className="wx-days">
            {list.map((d, i) => {
              const w = days?.[d]?.w, dt = new Date(`${d}T12:00:00`)
              return <button key={d} className={`wx-day${d === day ? ' on' : ''}`} onClick={() => go(d)} aria-pressed={d === day}>
                <small>{i === 0 ? 'Auj.' : dt.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')} {dt.getDate()}</small>
                <span className="wx-day-ic">{w ? <WeatherIcon w={w} size={30} /> : <i className="sk" />}</span>
                <span className="day-temp">{w ? <><b>{w.max}°</b> {w.min}°</> : ' '}</span>
              </button>
            })}
          </div>

          {error && !sel && <p className="empty">{error}</p>}
          {!error && !days && <div className="wx-sk"><span className="sk" /><span className="sk" /></div>}
          {days && !sel && <p className="empty">Pas de prévision pour ce jour (7 jours maximum).</p>}
          {sel && <DayView d={sel} nowIdx={nowIdx} hover={hover} setHover={setHover} />}
          <p className="wx-source">Prévisions <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a></p>
        </>}
    </Screen>
  )
}

function DayView({ d, nowIdx, hover, setHover }: { d: DayDetail; nowIdx: number; hover: number | null; setHover: (i: number | null) => void }) {
  const hum = d.hours.length ? Math.round(d.hours.reduce((s, x) => s + x.humidity, 0) / d.hours.length) : null
  const date = new Date(`${d.day}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  const strip = useRef<HTMLDivElement>(null)
  // aujourd'hui : la liste horaire commence à l'heure actuelle
  useLayoutEffect(() => {
    const el = strip.current?.children[Math.max(0, nowIdx)] as HTMLElement | undefined
    const box = strip.current
    if (box) box.scrollLeft = el && nowIdx > 0 ? el.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft - 10 : 0
  }, [d.day, nowIdx])
  return <>
    <div className="wx-hero fade-in">
      <WeatherIcon w={d.w} size={76} />
      <div>
        <div className="wx-date">{date}</div>
        <div className="wx-big"><b>{d.w.max}°</b><span>{d.w.min}°</span></div>
        <div className="muted">{describe(d.w)}{d.feelsMax != null && d.feelsMin != null ? ` · ressenti ${Math.round(d.feelsMax)}° / ${Math.round(d.feelsMin)}°` : ''}</div>
      </div>
    </div>

    <section className="card wx-card">
      <div className="wx-card-title">Température <span className="muted">heure par heure</span></div>
      <TempChart hours={d.hours} nowIdx={nowIdx} hover={hover} setHover={setHover} />
    </section>

    <section className="card wx-card">
      <div className="wx-card-title">Risque de pluie <span className="muted">{d.rainPctMax != null ? `jusqu'à ${d.rainPctMax} %` : ''}{d.mm >= 0.1 ? ` · ${d.mm.toFixed(1).replace('.', ',')} mm` : ''}</span></div>
      <RainChart hours={d.hours} nowIdx={nowIdx} hover={hover} setHover={setHover} />
    </section>

    <div className="wx-hours" ref={strip}>
      {d.hours.map((x, i) => <div key={x.time} className={`wx-hour${i === nowIdx ? ' now' : ''}`}>
        <small>{i === nowIdx ? 'Maint.' : h(x.time)}</small>
        <WeatherIcon w={x.w} size={28} />
        <b>{Math.round(x.temp)}°</b>
        <small className="wx-pct">{x.rainPct}%</small>
      </div>)}
    </div>

    <div className="wx-tiles">
      {d.sunrise && d.sunset && <Tile label="Soleil" value={`${h(d.sunrise)}${d.sunrise.slice(3)} → ${h(d.sunset)}${d.sunset.slice(3)}`} sub="lever → coucher" />}
      {d.windMax != null && <Tile label="Vent" value={`${Math.round(d.windMax)} km/h`} sub={d.gustMax != null ? `rafales ${Math.round(d.gustMax)} km/h` : undefined} />}
      {d.uv != null && <Tile label="Indice UV" value={`${Math.round(d.uv)}`} sub={uvLabel(d.uv)} />}
      {hum != null && <Tile label="Humidité" value={`${hum} %`} sub="moyenne" />}
    </div>
  </>
}

const Tile = ({ label, value, sub }: { label: string; value: string; sub?: string }) =>
  <div className="wx-tile"><small>{label}</small><b>{value}</b>{sub && <span className="muted">{sub}</span>}</div>

/** Largeur réelle du graphique (le SVG est dessiné au pixel près, le texte n'est pas déformé) */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(320)
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

type ChartProps = { hours: HourWeather[]; nowIdx: number; hover: number | null; setHover: (i: number | null) => void }
const PAD = { l: 26, r: 8 }
// doigt posé / glissé sur un graphique : l'heure sous le doigt (partagée entre les deux graphiques)
function scrub(e: React.PointerEvent, n: number, w: number, setHover: (i: number | null) => void) {
  const x = e.clientX - (e.currentTarget as Element).getBoundingClientRect().left
  setHover(Math.max(0, Math.min(n - 1, Math.round(((x - PAD.l) / (w - PAD.l - PAD.r)) * (n - 1)))))
}

function TempChart({ hours, nowIdx, hover, setHover }: ChartProps) {
  const [ref, w] = useWidth()
  const H = 132, top = 18, bottom = 22, n = hours.length
  if (n < 2) return null
  const temps = hours.map((x) => x.temp)
  const lo = Math.floor(Math.min(...temps) - 1), hi = Math.ceil(Math.max(...temps) + 1)
  const x = (i: number) => PAD.l + (i / (n - 1)) * (w - PAD.l - PAD.r)
  const y = (t: number) => top + (1 - (t - lo) / (hi - lo)) * (H - top - bottom)
  const line = hours.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.temp).toFixed(1)}`).join(' ')
  const iMax = temps.indexOf(Math.max(...temps)), iMin = temps.indexOf(Math.min(...temps))
  const ticks = [lo, Math.round((lo + hi) / 2), hi]
  const sel = hover ?? null
  return (
    <div ref={ref} className="wx-chart" onPointerDown={(e) => scrub(e, n, w, setHover)} onPointerMove={(e) => e.buttons || e.pointerType === 'touch' ? scrub(e, n, w, setHover) : undefined}>
      <svg width={w} height={H} role="img" aria-label={`Température de ${Math.round(Math.min(...temps))}° à ${Math.round(Math.max(...temps))}°`}>
        <defs><linearGradient id="wx-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={TEMP} stopOpacity=".28" /><stop offset="1" stopColor={TEMP} stopOpacity="0" /></linearGradient></defs>
        {ticks.map((t) => <g key={t}><line x1={PAD.l} x2={w - PAD.r} y1={y(t)} y2={y(t)} className="wx-grid" /><text x={PAD.l - 5} y={y(t) + 3.5} className="wx-axis" textAnchor="end">{t}°</text></g>)}
        {[0, 6, 12, 18, 23].map((i) => i < n && <text key={i} x={x(i)} y={H - 6} className="wx-axis" textAnchor={i === 0 ? 'start' : i === 23 ? 'end' : 'middle'}>{h(hours[i].time)}</text>)}
        {nowIdx >= 0 && <line x1={x(nowIdx)} x2={x(nowIdx)} y1={top - 6} y2={H - bottom} className="wx-now" />}
        <path d={`${line} L${x(n - 1)} ${H - bottom} L${x(0)} ${H - bottom} Z`} fill="url(#wx-area)" />
        <path d={line} fill="none" stroke={TEMP} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {sel == null && [iMax, iMin].map((i, k) => <g key={k}>
          <circle cx={x(i)} cy={y(temps[i])} r="4" fill={TEMP} className="wx-dot" />
          <text x={Math.min(Math.max(x(i), PAD.l + 14), w - PAD.r - 12)} y={k && y(temps[i]) + 16 < H - bottom ? y(temps[i]) + 16 : y(temps[i]) - 8} className="wx-val" textAnchor="middle">{Math.round(temps[i])}°</text>
        </g>)}
        {sel != null && <g>
          <line x1={x(sel)} x2={x(sel)} y1={top - 6} y2={H - bottom} className="wx-cross" />
          <circle cx={x(sel)} cy={y(temps[sel])} r="5" fill={TEMP} className="wx-dot" />
        </g>}
      </svg>
      {sel != null && <Tip x={x(sel)} w={w}><b>{h(hours[sel].time)} · {Math.round(hours[sel].temp)}°</b> ressenti {Math.round(hours[sel].feels)}°</Tip>}
    </div>
  )
}

function RainChart({ hours, nowIdx, hover, setHover }: ChartProps) {
  const [ref, w] = useWidth()
  const H = 96, top = 14, bottom = 22, n = hours.length
  if (n < 2) return null
  const step = (w - PAD.l - PAD.r) / (n - 1)
  const bw = Math.max(3, step - 2)  // 2 px d'espace entre les barres
  const x = (i: number) => PAD.l + i * step
  const y = (p: number) => top + (1 - p / 100) * (H - top - bottom)
  const sel = hover
  return (
    <div ref={ref} className="wx-chart" onPointerDown={(e) => scrub(e, n, w, setHover)} onPointerMove={(e) => e.buttons || e.pointerType === 'touch' ? scrub(e, n, w, setHover) : undefined}>
      <svg width={w} height={H} role="img" aria-label="Risque de pluie heure par heure">
        {[0, 50, 100].map((p) => <g key={p}><line x1={PAD.l} x2={w - PAD.r} y1={y(p)} y2={y(p)} className="wx-grid" /><text x={PAD.l - 5} y={y(p) + 3.5} className="wx-axis" textAnchor="end">{p}%</text></g>)}
        {[0, 6, 12, 18, 23].map((i) => i < n && <text key={i} x={x(i)} y={H - 6} className="wx-axis" textAnchor={i === 0 ? 'start' : i === 23 ? 'end' : 'middle'}>{h(hours[i].time)}</text>)}
        {hours.map((p, i) => p.rainPct > 0 && <rect key={i} x={x(i) - bw / 2} y={y(p.rainPct)} width={bw} height={Math.max(1, y(0) - y(p.rainPct))} rx={Math.min(2, bw / 2)}
          fill={RAIN} opacity={sel == null || sel === i ? 1 : 0.45} />)}
        <line x1={PAD.l} x2={w - PAD.r} y1={y(0)} y2={y(0)} className="wx-base" />
        {nowIdx >= 0 && <line x1={x(nowIdx)} x2={x(nowIdx)} y1={top - 6} y2={H - bottom} className="wx-now" />}
        {sel != null && <line x1={x(sel)} x2={x(sel)} y1={top - 6} y2={H - bottom} className="wx-cross" />}
      </svg>
      {sel != null && <Tip x={x(sel)} w={w}><b>{h(hours[sel].time)} · {hours[sel].rainPct} %</b>{hours[sel].mm >= 0.1 ? ` ${hours[sel].mm.toFixed(1).replace('.', ',')} mm` : ' pas de pluie'}</Tip>}
    </div>
  )
}

const Tip = ({ x, w, children }: { x: number; w: number; children: React.ReactNode }) =>
  <div className="wx-tip" style={{ left: Math.min(Math.max(x, 70), w - 70) }}>{children}</div>
