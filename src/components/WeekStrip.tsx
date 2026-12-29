import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, type CalEvent } from '../lib/supabase'
import { useMe } from '../lib/auth'
import { readCache, useOnResume, writeCache } from '../lib/network'
import { monthBars, occursOn, ymdOf } from '../lib/tools'
import { eventColor, useCalColors } from '../lib/calColors'
import { useBirthdays } from '../lib/birthdays'
import { holidayEvents } from '../lib/holidays'
import { useWeather } from '../lib/weather'
import { WeatherIcon } from './WeatherIcon'
import { IconBack } from './Icons'
import { useLongPress } from './useLongPress'

type Row = CalEvent & { event_replies?: { user_id: string; going: boolean }[]; event_files?: { id: string }[] }
const DAYS = 60

/**
 * Accueil : barre des jours qui arrivent (petits ronds, point de couleur s'il y a un événement, trait continu s'il dure plusieurs jours), défilable,
 * bouton « Aujourd'hui » pour revenir au début. Toucher un jour = le calendrier sur ce jour (voir, créer).
 */
export function WeekStrip() {
  const nav = useNavigate()
  const me = useMe()
  const [saved, setEvents] = useState<Row[]>(() => readCache<Row[]>('calendar', []))
  const year = new Date().getFullYear()
  const events: Row[] = [...saved, ...useBirthdays(), ...holidayEvents(year, year + 1)]
  const colors = useCalColors()
  const [away, setAway] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  const weather = useWeather()

  const load = () => {
    const query = (files: boolean) => supabase.from('events').select(`*, event_replies(user_id, going)${files ? ', event_files(id)' : ''}`).order('day').order('at_time', { nullsFirst: true })
    query(true).then(async (res) => (res.error ? query(false) : res)).then(({ data }) => {
      if (!data) return
      const rows = data as unknown as Row[]
      setEvents(rows); writeCache('calendar', rows)
    })
  }
  useEffect(load, [])
  useOnResume(load)

  const days = Array.from({ length: DAYS }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return ymdOf(d) })
  // événements de plusieurs jours : mêmes traits que le calendrier, sur une seule ligne de jours
  const bars = monthBars(days, events, DAYS)
  const kind = (e: Row) => e.event_replies?.some((r) => r.user_id === me && !r.going) ? 'no' : ''
  const tint = (e: Row) => ({ '--ev': eventColor(colors, e) }) as React.CSSProperties
  const hasWx = days.slice(0, 7).some((d) => weather[d])
  const toToday = () => bar.current?.scrollTo({ left: 0, behavior: 'smooth' })

  return (
    <div className="day-strip">
      <div className="day-bar" ref={bar} onScroll={(e) => setAway(e.currentTarget.scrollLeft > 40)}>
        {days.map((d, i) => {
          const dt = new Date(`${d}T12:00:00`)
          const evs = events.filter((e) => occursOn(e, d))
          const under = bars.filter((b) => b.col <= i && i < b.col + b.len)
          const dots = evs.filter((e) => !under.some((b) => b.e === e))
          const first = dt.getDate() === 1
          const wx = i < 7 ? weather[d] : undefined  // accueil : météo sur les 7 premiers jours seulement
          const label = first ? dt.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '') : dt.toLocaleDateString('fr-FR', { weekday: 'narrow' })
          return <DayDot key={d} className={`day-dot${i === 0 ? ' today' : ''}${wx ? ' wx' : ''}`}
            onOpen={() => nav(`/calendar?day=${d}`, { state: { from: '/' } })}
            onWeather={() => { if (wx) nav(`/meteo/${d}`, { state: { from: '/' } }) }}
            label={`${dt.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}${wx ? `, ${wx.max}° / ${wx.min}°` : ''}${evs.length ? `, ${evs.length} événement${evs.length > 1 ? 's' : ''}` : ''}`}>
            {/* météo : le jour passe au-dessus, l'icône remplace le rond, max / min en dessous */}
            {wx ? <>
              <small>{label} {dt.getDate()}</small>
              <span className="day-wx"><WeatherIcon w={wx} /></span>
              <span className="day-temp"><b>{wx.max}°</b> {wx.min}°</span>
            </> : <>
              <small>{label}</small>
              <b>{dt.getDate()}</b>
              {hasWx && <span className="day-temp" />}
            </>}
            <span className="day-marks">
              {under.map((b) => <span key={b.e.id} style={tint(b.e)} className={`day-line ${kind(b.e)}${b.lane ? ' low' : ''}${b.first && b.col === i ? ' first' : ''}${b.last && b.col + b.len - 1 === i ? ' last' : ''}`} />)}
              {dots.length > 0 && <span className={`day-pts${under.some((b) => !b.lane) ? ' low' : ''}`}>{dots.slice(0, 3).map((e) => <i key={e.id} style={tint(e)} className={kind(e)} />)}</span>}
            </span>
          </DayDot>
        })}
      </div>
      {away && <button className="day-today" onClick={toToday} aria-label="Revenir à aujourd'hui"><IconBack size={22} /></button>}
    </div>
  )
}

/** Un jour : toucher = calendrier sur ce jour, appui long = météo détaillée */
function DayDot({ className, label, onOpen, onWeather, children }: { className: string; label: string; onOpen: () => void; onWeather: () => void; children: React.ReactNode }) {
  const press = useLongPress(onWeather, () => onOpen())
  return <button className={className} aria-label={label} {...press}>{children}</button>
}
