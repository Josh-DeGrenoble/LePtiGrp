import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { WeatherIcon } from '../components/WeatherIcon'
import { EmptyState } from '../components/EmptyState'
import { IconSun } from '../components/Icons'
import { ymdOf } from '../lib/tools'
import { describe, useWeatherDetail, type DayDetail, type HourWeather } from '../lib/weather'

const TEMP = '#f59e0b'
const RAIN = '#3b82f6'
const PX = 32          // largeur d'une heure dans la frise
const AXIS = 36        // colonne fixe des graduations, à gauche
const m = (n: number) => `${n.toLocaleString('fr-FR').replace(/\s/g, '\u00a0')}\u00a0m`  // espace insécable classique (Sora n'a pas l'espace fine)
const cm = (n: number) => `${n < 1 ? '< 1' : Math.round(n)} cm`
const h = (t: string) => `${Number(t.slice(0, 2))}h`
const hm = (t: string) => `${Number(t.slice(0, 2))}h${t.slice(3, 5)}`
const dur = (s: number) => { const m = Math.round(s / 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` }
const uvLabel = (u: number) => u < 3 ? 'faible' : u < 6 ? 'modéré' : u < 8 ? 'fort' : u < 11 ? 'très fort' : 'extrême'
const DIRS = ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest']
const dirLabel = (deg: number) => DIRS[Math.round(deg / 45) % 8]
const dayShort = (d: string, i: number) => {
  const dt = new Date(`${d}T12:00:00`)
  return `${i === 0 ? 'Auj.' : dt.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')} ${dt.getDate()}`
}

type Hour = HourWeather & { day: string; i: number }

/** Météo détaillée : /meteo/AAAA-MM-JJ. Une seule frise heure par heure sur 16 jours : en la faisant glisser,
 *  le jour en haut et les infos du bas suivent ; toucher un jour en haut y amène la frise. */
export default function WeatherPage() {
  const { day: start = ymdOf(new Date()) } = useParams()
  const st = useLocation().state as { from?: string } | null
  const { city, days, error } = useWeatherDetail()
  const [day, setDay] = useState(start)
  const today = ymdOf(new Date())
  const list = useMemo(() => Object.keys(days ?? {}).sort().filter((d) => d >= today), [days, today])
  const sel = days?.[day] ?? null

  // frise : toutes les heures à la suite
  const hours: Hour[] = useMemo(() => {
    const out: Hour[] = []
    for (const d of list) for (const x of days![d].hours) out.push({ ...x, day: d, i: out.length })
    return out
  }, [list, days])
  const nowIdx = hours.findIndex((x) => x.day === today && Number(x.time.slice(0, 2)) === new Date().getHours())

  // la frise pilote le jour affiché ; un toucher sur un jour pilote la frise
  const scroller = useRef<HTMLDivElement>(null)
  const lock = useRef(0)
  const goTo = (d: string, smooth = true) => {
    const el = scroller.current, k = hours.findIndex((x) => x.day === d)
    if (!el || k < 0) return
    const target = d === today && nowIdx >= 0 ? Math.max(0, nowIdx - 2) : k
    lock.current = Date.now() + 700
    el.scrollTo({ left: target * PX, behavior: smooth ? 'smooth' : 'auto' })
  }
  useLayoutEffect(() => { if (hours.length) goTo(day, false) }, [hours.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => {
    const el = scroller.current
    if (!el || Date.now() < lock.current) return
    const k = Math.min(hours.length - 1, Math.max(0, Math.floor((el.scrollLeft + el.clientWidth / 3) / PX)))
    const d = hours[k]?.day
    if (d && d !== day) setDay(d)
  }
  const pick = (d: string) => { setDay(d); goTo(d) }

  // jours en haut : le jour choisi reste visible
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = strip.current, el = box?.querySelector<HTMLElement>('.wx-day.on')
    if (!box || !el) return
    const l = el.offsetLeft - box.offsetLeft, r = l + el.offsetWidth
    if (l < box.scrollLeft) box.scrollTo({ left: l, behavior: 'smooth' })
    else if (r > box.scrollLeft + box.clientWidth) box.scrollTo({ left: r - box.clientWidth, behavior: 'smooth' })
  }, [day, list.length])

  const fallback = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return ymdOf(d) })
  return (
    <Screen header={<><BackButton to={st?.from ?? '/'} /><h1 className="wx-title">Météo{city && <small>{city.name}</small>}</h1><span className="icon-btn" /></>}>
      {!city ? <EmptyState icon={<IconSun size={36} />} title="Pas de ville choisie"
          text="Choisis ta ville dans les paramètres pour voir la météo."
          action={<Link to="/settings" className="btn primary">Paramètres</Link>} />
        : <>
          <div className="wx-days" ref={strip}>
            {(list.length ? list : fallback).map((d, i) => {
              const w = days?.[d]?.w
              return <button key={d} className={`wx-day${d === day ? ' on' : ''}`} onClick={() => pick(d)} aria-pressed={d === day}>
                <small>{dayShort(d, i)}</small>
                <span className="wx-day-ic">{w ? <WeatherIcon w={w} size={30} /> : <i className="sk" />}</span>
                <span className="day-temp">{w ? <><b>{w.max}°</b> {w.min}°</> : ' '}</span>
              </button>
            })}
          </div>

          {error && !days && <p className="empty">{error}</p>}
          {!error && !days && <div className="wx-sk"><span className="sk" /><span className="sk" /></div>}
          {sel && <Hero d={sel} />}
          {hours.length > 1 && <Timeline hours={hours} nowIdx={nowIdx} scroller={scroller} onScroll={onScroll} />}
          {/* sous la frise : la carte n'apparaît que certains jours, elle ne doit pas décaler les graphiques */}
          {sel && <Snow d={sel} city={city.name} />}
          {sel && <Stats d={sel} />}
          <p className="wx-source">
            <a href={`https://www.windy.com/?${city.lat},${city.lon},10`} target="_blank" rel="noreferrer">Voir la météo de {city.name} sur Windy</a>
            <br />Données : Open-Meteo
          </p>
        </>}
    </Screen>
  )
}

function Hero({ d }: { d: DayDetail }) {
  const date = new Date(`${d.day}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  return <div className="wx-hero">
    <WeatherIcon w={d.w} size={76} />
    <div>
      <div className="wx-date">{date}</div>
      <div className="wx-big"><b>{d.w.max}°</b><span>{d.w.min}°</span></div>
      <div className="muted">{describe(d.w)}{d.feelsMax != null && d.feelsMin != null ? ` · ressenti ${Math.round(d.feelsMax)}° / ${Math.round(d.feelsMin)}°` : ''}</div>
    </div>
  </div>
}

/** Frise heure par heure : température, risque de pluie et détail horaire défilent ensemble. Toucher = détail de l'heure. */
function Timeline({ hours, nowIdx, scroller, onScroll }: { hours: Hour[]; nowIdx: number; scroller: React.RefObject<HTMLDivElement | null>; onScroll: () => void }) {
  const n = hours.length, W = n * PX
  const [tip, setTip] = useState<number | null>(null)
  const temps = hours.map((x) => x.temp)
  const lo = Math.floor(Math.min(...temps) - 1), hi = Math.ceil(Math.max(...temps) + 1)
  const TH = 120, Ttop = 22, Tbot = 6, RH = 64, Rtop = 6
  const x = (i: number) => i * PX + PX / 2
  const yT = (t: number) => Ttop + (1 - (t - lo) / (hi - lo)) * (TH - Ttop - Tbot)
  const yR = (p: number) => Rtop + (1 - p / 100) * (RH - Rtop)
  const line = hours.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${yT(p.temp).toFixed(1)}`).join(' ')
  const tTicks = [lo, Math.round((lo + hi) / 2), hi]
  const mids = hours.filter((x) => x.time.startsWith('00')).map((x) => x.i)
  const bw = PX - 4
  const onTap = (e: React.MouseEvent) => {
    const k = Math.floor((e.clientX - (e.currentTarget as HTMLElement).getBoundingClientRect().left - AXIS) / PX)
    setTip(k === tip ? null : Math.max(0, Math.min(n - 1, k)))
  }
  const t = tip != null ? hours[tip] : null
  return (
    <section className="card wx-timeline">
      <div className="wx-axis-col" aria-hidden>
        <div className="wx-row-title">Température</div>
        <div className="wx-ticks" style={{ height: TH }}>{tTicks.map((v) => <span key={v} style={{ top: yT(v) - 7 }}>{v}°</span>)}</div>
        <div className="wx-row-title">Risque de pluie</div>
        <div className="wx-ticks" style={{ height: RH }}>{[0, 50, 100].map((v) => <span key={v} style={{ top: yR(v) - 7 }}>{v}%</span>)}</div>
      </div>
      <div className="wx-scroll" ref={scroller} onScroll={onScroll}>
        <div className="wx-inner" style={{ width: W + AXIS + 8, paddingLeft: AXIS }} onClick={onTap}>
          <div className="wx-row-title" />
          <svg width={W} height={TH} role="img" aria-label="Température heure par heure">
            <defs><linearGradient id="wx-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={TEMP} stopOpacity=".28" /><stop offset="1" stopColor={TEMP} stopOpacity="0" /></linearGradient></defs>
            {tTicks.map((v) => <line key={v} x1={0} x2={W} y1={yT(v)} y2={yT(v)} className="wx-grid" />)}
            {mids.map((i) => <g key={i}><line x1={i * PX} x2={i * PX} y1={0} y2={TH} className="wx-mid" />
              <text x={i * PX + 4} y={11} className="wx-dayname">{new Date(`${hours[i].day}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })}</text></g>)}
            {nowIdx >= 0 && <line x1={x(nowIdx)} x2={x(nowIdx)} y1={Ttop - 6} y2={TH} className="wx-now" />}
            <path d={`${line} L${x(n - 1)} ${TH} L${x(0)} ${TH} Z`} fill="url(#wx-area)" />
            <path d={line} fill="none" stroke={TEMP} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {tip != null && <><line x1={x(tip)} x2={x(tip)} y1={Ttop - 6} y2={TH} className="wx-cross" /><circle cx={x(tip)} cy={yT(temps[tip])} r="5" fill={TEMP} className="wx-dot" /></>}
          </svg>
          <div className="wx-row-title" />
          <svg width={W} height={RH} role="img" aria-label="Risque de pluie heure par heure">
            {[50, 100].map((v) => <line key={v} x1={0} x2={W} y1={yR(v)} y2={yR(v)} className="wx-grid" />)}
            {mids.map((i) => <line key={i} x1={i * PX} x2={i * PX} y1={0} y2={RH} className="wx-mid" />)}
            {hours.map((p, i) => p.rainPct > 0 && <rect key={i} x={x(i) - bw / 2} y={yR(p.rainPct)} width={bw} height={Math.max(1, yR(0) - yR(p.rainPct))} rx="2"
              fill={RAIN} opacity={tip == null || tip === i ? 1 : 0.45} />)}
            <line x1={0} x2={W} y1={yR(0)} y2={yR(0)} className="wx-base" />
            {nowIdx >= 0 && <line x1={x(nowIdx)} x2={x(nowIdx)} y1={0} y2={RH} className="wx-now" />}
            {tip != null && <line x1={x(tip)} x2={x(tip)} y1={0} y2={RH} className="wx-cross" />}
          </svg>
          <div className="wx-hours">
            {hours.map((p) => <div key={p.i} className={`wx-hour${p.i === nowIdx ? ' now' : ''}${p.i === tip ? ' on' : ''}`}>
              <small>{h(p.time)}</small>
              <WeatherIcon w={p.w} size={22} />
              <b>{Math.round(p.temp)}°</b>
              <small className="wx-pct">{p.rainPct}%</small>
            </div>)}
          </div>
          {t && <div className="wx-tip" style={{ left: AXIS + Math.min(Math.max(x(tip!), 110), W - 110) }}>
            <b>{new Date(`${t.day}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')} {h(t.time)} · {Math.round(t.temp)}°</b>
            <span>ressenti {Math.round(t.feels)}° · pluie {t.rainPct} %{t.mm >= 0.1 ? ` (${t.mm.toFixed(1).replace('.', ',')} mm)` : ''} · vent {Math.round(t.wind)} km/h</span>
            {t.mm >= 0.1 && t.snowLine != null && <span>{t.snow >= 0.1 ? `neige ${t.snow.toFixed(1).replace('.', ',')} cm · ` : ''}limite pluie-neige {m(t.snowLine)}</span>}
          </div>}
        </div>
      </div>
    </section>
  )
}

function Stats({ d }: { d: DayDetail }) {
  const hum = d.hours.length ? Math.round(d.hours.reduce((s, x) => s + x.humidity, 0) / d.hours.length) : null
  const tiles: [string, string, string?][] = []
  if (d.sunrise && d.sunset) tiles.push(['Soleil', `${hm(d.sunrise)} → ${hm(d.sunset)}`, d.daylight != null ? `${dur(d.daylight)} de jour` : 'lever → coucher'])
  if (d.sunshine != null) tiles.push(['Ensoleillement', dur(d.sunshine), d.daylight ? `${Math.round((d.sunshine / d.daylight) * 100)} % de la journée` : undefined])
  tiles.push(['Pluie', d.mm >= 0.1 ? `${d.mm.toFixed(1).replace('.', ',')} mm` : 'Aucune',
    [d.rainPctMax != null ? `risque max ${d.rainPctMax} %` : '', d.rainHours ? `${Math.round(d.rainHours)} h de pluie` : ''].filter(Boolean).join(' · ') || undefined])
  if (d.windMax != null) tiles.push(['Vent', `${Math.round(d.windMax)} km/h`,
    [d.windDir != null ? `du ${dirLabel(d.windDir)}` : '', d.gustMax != null ? `rafales ${Math.round(d.gustMax)}` : ''].filter(Boolean).join(' · ') || undefined])
  if (d.uv != null) tiles.push(['Indice UV', `${Math.round(d.uv)}`, uvLabel(d.uv)])
  if (hum != null) tiles.push(['Humidité', `${hum} %`, 'moyenne'])
  return <div className="wx-tiles">
    {tiles.map(([label, value, sub]) => <div key={label} className="wx-tile"><small>{label}</small><b>{value}</b>{sub && <span className="muted">{sub}</span>}</div>)}
  </div>
}

/** Neige : limite pluie-neige (altitude) + quantité, en ville et au-dessus de la limite.
 *  Affichée seulement s'il neige en ville ou si la limite descend sous 2 500 m pendant les précipitations. */
function Snow({ d, city }: { d: DayDetail; city: string }) {
  if (d.snowLine == null || (d.snowCm < 0.5 && d.snowLine > 2500)) return null
  const line = d.snowLine, elev = d.elevation ?? 0
  const top = Math.ceil(Math.max(2000, line + 900, elev + 600) / 500) * 500
  const y = (alt: number) => 94 - (Math.min(alt, top) / top) * 84
  const here = d.snowCm >= 0.5 ? cm(d.snowCm) : line > elev + 200 ? 'Pluie' : 'Quelques flocons'
  const above = Math.max(d.mountainCm, Math.round(d.snowCm))
  const mountain = '0,94 0,84 16,76 34,56 48,62 70,12 90,44 104,40 120,60 120,94'
  return <section className="card wx-snow">
    <svg viewBox="0 0 120 100" className="wx-snow-art" role="img" aria-label={`Limite pluie-neige vers ${m(line)}`}>
      <defs>
        <linearGradient id="wx-rock" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#94a3b8" /><stop offset="1" stopColor="#64748b" /></linearGradient>
        <clipPath id="wx-cap"><rect x="0" y="0" width="120" height={y(line)} /></clipPath>
      </defs>
      <polygon points={mountain} fill="url(#wx-rock)" />
      <polygon points={mountain} fill="#f8fafc" clipPath="url(#wx-cap)" className="wx-snow-cap" />
      <line x1="0" x2="120" y1={y(line)} y2={y(line)} className="wx-snow-line" />
      <circle cx="8" cy={Math.min(y(elev), 88)} r="3.5" className="wx-snow-town" />
    </svg>
    <div className="wx-snow-info">
      <small>Limite pluie-neige</small>
      <b className="wx-snow-big">{m(line)}</b>
      <div className="wx-snow-row"><span>Au-dessus</span><b>{above >= 1 ? `≈ ${cm(above)}` : 'Quelques flocons'}</b></div>
      <div className="wx-snow-row"><span><i className="wx-snow-dot" />{city}{d.elevation != null ? ` · ${m(d.elevation)}` : ''}</span><b>{here}</b></div>
    </div>
  </section>
}
