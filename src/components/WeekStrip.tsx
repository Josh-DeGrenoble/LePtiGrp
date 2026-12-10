import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase, type CalEvent } from '../lib/supabase'
import { readCache, useOnResume, writeCache } from '../lib/network'
import { occurrenceStart, ymdOf } from '../lib/tools'
import { IconPlus } from './Icons'

type Row = CalEvent & { event_replies?: { user_id: string; going: boolean }[]; event_files?: { id: string }[] }
const hour = (t: string | null) => (t ? t.slice(0, 5).replace(':', 'h').replace(/h00$/, 'h') : '')
const scope = (e: Row) => e.conversation_id ? 'conv' : e.participants.length > 1 ? 'friends' : 'solo'
const MAX = 3

/** Accueil : les 7 prochains jours (même cache que le calendrier). Toucher un jour = ses événements. */
export function WeekStrip() {
  const nav = useNavigate()
  const [events, setEvents] = useState<Row[]>(() => readCache<Row[]>('calendar', []))
  const [picked, setPicked] = useState<string | null>(null)
  const [all, setAll] = useState(false)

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

  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return ymdOf(d) })
  const byDay = days.map((d) => events.filter((e) => occurrenceStart(e, d) !== null)
    .sort((a, b) => (a.at_time ?? '').localeCompare(b.at_time ?? '')))
  // liste : le jour touché, sinon toute la semaine (un événement sur plusieurs jours une seule fois)
  const seen = new Set<string>()
  const list = days.flatMap((d, i) => (picked && d !== picked ? [] : byDay[i].map((e) => ({ e, d }))))
    .filter(({ e, d }) => { const k = `${e.id}:${occurrenceStart(e, d)}`; if (!picked && seen.has(k)) return false; seen.add(k); return true })
  const shown = all ? list : list.slice(0, MAX)
  const dayName = (d: string, i: number) => i === 0 ? "Auj." : i === 1 ? 'Dem.' : new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' })
  const open = (e: Row) => nav(`/calendar/${e.id}`, { state: { from: '/' } })

  return (
    <section className="week-strip">
      <div className="week-head">
        <b>Cette semaine</b>
        <Link to="/calendar" state={{ from: '/' }} className="link-btn">Calendrier</Link>
      </div>
      <div className="week-days">
        {days.map((d, i) => {
          const dt = new Date(`${d}T12:00:00`)
          return <button key={d} className={`week-day${i === 0 ? ' today' : ''}${picked === d ? ' on' : ''}`}
            onClick={() => { setPicked(picked === d ? null : d); setAll(false) }} aria-pressed={picked === d}>
            <small>{dt.toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '')}</small>
            <b>{dt.getDate()}</b>
            <span className="cal-dots">{byDay[i].slice(0, 3).map((e) => <i key={e.id} className={scope(e)} />)}</span>
          </button>
        })}
      </div>
      {list.length === 0
        ? <div className="week-empty">
            <span className="muted">{picked ? 'Rien ce jour-là' : 'Rien de prévu'}</span>
            <Link to={`/calendar/new${picked ? `?day=${picked}` : ''}`} state={{ from: '/' }} className="link-btn with-icon"><IconPlus size={16} /> Proposer</Link>
          </div>
        : <div className="week-list">
            {shown.map(({ e, d }) => {
              const i = days.indexOf(d)
              return <button key={`${e.id}${d}`} className="week-event" onClick={() => open(e)}>
                <i className={`week-bar ${scope(e)}`} />
                {!picked && <span className="week-when">{dayName(d, i)}</span>}
                <span className="week-title">{e.title}</span>
                {e.at_time && <small className="muted">{hour(e.at_time)}</small>}
              </button>
            })}
            {list.length > MAX && <button className="link-btn week-more" onClick={() => setAll(!all)}>
              {all ? 'Moins' : `+${list.length - MAX} autre${list.length - MAX > 1 ? 's' : ''}`}</button>}
          </div>}
    </section>
  )
}
