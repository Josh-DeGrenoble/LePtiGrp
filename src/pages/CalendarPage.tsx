import { useEffect, useState } from 'react'
import { useSwipeX } from '../lib/swipeX'
import { Link, useLocation, useMatch, useNavigate, useSearchParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton, goBack } from '../components/BackButton'
import { HeaderMenu } from '../components/HeaderMenu'
import { IconBack, IconPlus, IconUser, IconUsers, IconUserPlus, IconCalendar, IconClip, IconGear, IconGift } from '../components/Icons'
import { CreateSheet } from '../components/CreateSheet'
import { NewEventFiles, type NewFile } from '../components/EventFiles'
import { cleanName, uploadEventFile } from '../lib/eventFiles'
import { saveReminder } from '../lib/eventReminder'
import { ShareChooser } from '../components/ShareChooser'
import { EventForm, type EventFields } from '../components/EventForm'
import { ask, notify } from '../components/Dialog'
import { errMsg } from '../lib/supabase'
import { supabase, type CalEvent, type ConvSummary } from '../lib/supabase'
import { readCache, useOnResume, writeCache } from '../lib/network'
import { flushWrites } from '../lib/offlineDb'
import { useMe } from '../lib/auth'
import { cachedConversations, fetchConversations } from '../lib/myConversations'
import { createTool, monthBars, nextOccurrence, occurrenceEnd, occurrenceStart, occursOn, spanOf, type Share } from '../lib/tools'
import { EmptyState } from '../components/EmptyState'
import { WeatherIcon } from '../components/WeatherIcon'
import { calKind, eventColor, useCalColors } from '../lib/calColors'
import { ageOn, useBirthdays, type BirthdayEvent } from '../lib/birthdays'
import { holidayEvents } from '../lib/holidays'
import { useWeather } from '../lib/weather'

type Row = CalEvent & { event_replies: { user_id: string; going: boolean }[]; event_files?: { id: string }[]; birthday?: true; holiday?: true; off?: boolean }
const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** « À venir » : anniversaires des amis, jours fériés et fêtes des 60 prochains jours seulement (les autres se voient en changeant de mois) */
const BIRTHDAYS_AHEAD = 60
const hour = (t: string | null) => (t ? t.slice(0, 5).replace(':', 'h').replace(/h00$/, 'h') : '')

const birthdayAge = (e: BirthdayEvent, on: string) => { const n = ageOn(e, on); return n ? `${n} an${n > 1 ? 's' : ''}` : '' }

/** Calendrier : tous mes événements (perso, de mes convs, proposés par des amis), d'où que je l'ouvre */
export default function CalendarPage() {
  const me = useMe()
  const nav = useNavigate()
  const st = useLocation().state as { from?: string; root?: string } | null
  const [saved, setEvents] = useState<Row[]>(() => readCache<Row[]>('calendar', []))
  const [convs, setConvs] = useState<ConvSummary[]>(cachedConversations)
  const birthdays = useBirthdays()
  const colors = useCalColors()
  const tint = (e: Row) => ({ '--ev': eventColor(colors, e) }) as React.CSSProperties
  const today = ymd(new Date())
  // /calendar?day=AAAA-MM-JJ (barre des jours de l'accueil) : ouvert sur ce jour
  const [params] = useSearchParams()
  const isNew = !!useMatch('/calendar/new')
  const dayParam = !isNew && /^\d{4}-\d{2}-\d{2}$/.test(params.get('day') ?? '') ? params.get('day') : null
  const [month, setMonth] = useState(() => { const d = dayParam ? new Date(`${dayParam}T12:00:00`) : new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const year = new Date().getFullYear()
  const events: Row[] = [...saved, ...birthdays, ...holidayEvents(year, year + 1, month.getFullYear())]
  const [picked, setPicked] = useState<string | null>(dayParam)
  const wx = useWeather()
  const [past, setPast] = useState(false)
  const [monthOnly, setMonthOnly] = useState(false)
  // création (pop-up) : ouverte par le +, ou par /calendar/new?day&q&conv (depuis un sondage de dates) ; &type=rappel = ouvert sur « Rappel perso » (widget)
  const [form, setForm] = useState<EventFields | null>(null)
  const [share, setShare] = useState<Share>({ mode: 'me', conv: null, ids: [] })
  const [files, setFiles] = useState<NewFile[]>([])
  const [busy, setBusy] = useState(false)
  const startNew = (day: string | null, q = '', conv: string | null = null) => {
    setForm({ title: q, day: day ? new Date(`${day}T00:00:00`) : null, end: null, time: '', place: '', repeat: null, until: null, notes: '', flex: false, birthday: false, remind: null })
    setShare({ mode: conv ? 'conv' : 'me', conv, ids: [] }); setFiles([])
  }
  useEffect(() => { if (isNew) startNew(params.get('day') ?? today, params.get('q') ?? '', params.get('conv')) }, [isNew]) // eslint-disable-line react-hooks/exhaustive-deps
  const closeNew = () => { setForm(null); if (isNew) { if (st?.from) goBack(nav, st.from); else nav('/calendar', { replace: true, state: st }) } }
  // une saisie commencée n'est pas perdue par erreur
  const askClose = async (reminderTyped: boolean) => {
    if (busy) return
    const eventTyped = !!form && !!(files.length || form.title.trim() || form.place.trim() || form.notes.trim())
    if ((eventTyped || reminderTyped) && !(await ask(`Fermer sans créer ${eventTyped ? "l'événement" : 'le rappel'} ?`))) return
    closeNew()
  }
  const create = async () => {
    if (!form?.day) return
    setBusy(true)
    try {
      const item = await createTool('calendar', {
        title: form.title.trim(), day: ymd(form.day), ...(form.end && { end_day: ymd(form.end) }), at_time: form.time || null, place: form.place.trim() || null,
        repeat: form.repeat, repeat_until: form.repeat ? form.until : null, ...(form.notes.trim() && { notes: form.notes.trim() }), ...(form.flex && { flex: true }), ...(form.birthday && { is_birthday: true }),
      }, share, me)
      if (form.remind) {
        const err = await saveReminder(item.id, me, form.remind)
        if (err) notify(`Événement créé, mais le rappel n'a pas été enregistré : ${errMsg(err)}`)
      }
      // l'événement existe : un fichier refusé n'annule rien, on peut le rajouter depuis sa page
      const failed: string[] = []
      for (const f of files) {
        try { await uploadEventFile(item.id, f.file, share.mode !== 'me' && f.shared) } catch (e) { failed.push(`${cleanName(f.file.name)} (${errMsg(e)})`) }
      }
      if (failed.length) notify(`Événement créé, mais ces fichiers ne sont pas partis : ${failed.join(', ')}. Tu peux les rajouter ici.`)
      setForm(null)
      nav(`/calendar/${item.id}`, { replace: isNew, state: { from: isNew ? st?.from ?? '/calendar' : '/calendar', root: st?.root } })
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }

  const load = async () => {
    await flushWrites()
    const query = (files: boolean) => supabase.from('events').select(`*, event_replies(user_id, going)${files ? ', event_files(id)' : ''}`).order('day').order('at_time', { nullsFirst: true })
    // pièces jointes (event_files.sql) : seulement celles que je peux voir (RLS) ; table absente → liste sans trombone
    query(true).then(async (res) => (res.error ? query(false) : res))
      .then(({ data }) => {
        if (!data) return
        const rows = (data as unknown as Row[]).sort((x, y) => x.day.localeCompare(y.day) || (x.at_time ?? '').localeCompare(y.at_time ?? ''))
        setEvents(rows); writeCache('calendar', rows)
      })
    fetchConversations().then((d) => { if (d) setConvs(d) })
  }
  useEffect(() => { load() }, [])
  useOnResume(load)

  const convName = new Map(convs.map((c) => [c.id, c.name ?? 'Discussion']))
  const refused = (e: Row) => e.event_replies.some((r) => r.user_id === me && !r.going)
  const Scope = ({ e }: { e: Row }) => {
    if (e.holiday) return <span className="event-scope"><IconCalendar size={13} />{e.off ? 'Jour férié' : 'Fête'}</span>
    // événement marqué « Anniversaire » : le cadeau, avec le nom de la conv ou des amis s'il est partagé
    const gift = calKind(e) === 'birthday'
    const k = e.birthday ? 'birthday' : calKind({ ...e, is_birthday: false })
    if (gift && (k === 'birthday' || k === 'solo')) return <span className="event-scope"><IconGift size={13} />Anniversaire</span>
    return <span className="event-scope">
      {gift ? <IconGift size={13} /> : k === 'conv' ? <IconUsers size={13} /> : k === 'friends' ? <IconUserPlus size={13} /> : <IconUser size={13} />}
      {k === 'conv' ? convName.get(e.conversation_id!) ?? 'Conversation' : k === 'friends' ? `${e.participants.length - 1} ami${e.participants.length > 2 ? 's' : ''}` : 'Perso'}
    </span>
  }

  // grille du mois (semaines du lundi au dimanche)
  const first = (month.getDay() + 6) % 7
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => ymd(new Date(month.getFullYear(), month.getMonth(), i + 1)))]
  // mois avant celui d'aujourd'hui → « Passés » ; ce mois-ci ou après → « À venir » (on peut encore basculer à la main)
  const follow = (m: Date) => setPast(m.getFullYear() * 12 + m.getMonth() < now.getFullYear() * 12 + now.getMonth())
  const shift = (n: number) => { const m = new Date(month.getFullYear(), month.getMonth() + n, 1); setMonth(m); setPicked(null); follow(m) }
  const now = new Date()
  const atToday = month.getFullYear() === now.getFullYear() && month.getMonth() === now.getMonth() && !picked
  const swipe = useSwipeX(() => shift(-1), () => shift(1))
  const goToday = () => { setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); setPicked(null); setPast(false) }
  // événements de chaque jour du mois affiché (récurrences comprises)
  const byDay = new Map<string, Row[]>()
  for (const d of cells) if (d) { const l = events.filter((e) => occursOn(e, d)); if (l.length) byDay.set(d, l) }

  // événements de plusieurs jours : traits (2 lignes au plus) ; les autres, et ceux qui ne tiennent pas, restent en points
  const bars = monthBars(cells, events)
  const barsAt = (i: number) => bars.filter((b) => b.week * 7 + b.col <= i && i < b.week * 7 + b.col + b.len)
  const area = (i: number, len = 1) => ({ gridArea: `${Math.floor(i / 7) + 2} / ${(i % 7) + 1} / auto / span ${len}` })

  // chaque ligne = un événement à une date (la prochaine fois pour un événement récurrent)
  type Occ = { e: Row; on: string }
  const soon = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + BIRTHDAYS_AHEAD))
  // un événement sur plusieurs jours n'apparaît qu'une fois (à son 1er jour)
  const uniq = (l: Occ[]) => l.filter((o, i) => l.findIndex((x) => x.e.id === o.e.id && x.on === o.on) === i)
  const inMonth = (on: boolean) => uniq(cells.filter((d): d is string => !!d && (on ? d < today : d >= today))
    .flatMap((d) => (byDay.get(d) ?? []).map((e) => ({ e, on: occurrenceStart(e, d)! }))))
  const occs: Occ[] = picked ? events.filter((e) => occursOn(e, picked)).map((e) => ({ e, on: occurrenceStart(e, picked)! }))
    : monthOnly ? (past ? inMonth(true).reverse() : inMonth(false))
    : past ? events.filter((e) => !e.holiday && !nextOccurrence(e, today))
        .map((e) => ({ e, on: e.repeat ? e.repeat_until ?? e.day : e.day })).sort((a, b) => b.on.localeCompare(a.on))
    : events.map((e) => ({ e, on: nextOccurrence(e, today) })).filter((o): o is Occ => !!o.on && ((!o.e.birthday && !o.e.holiday) || o.e.owner_id === me || o.on <= soon))
        .sort((a, b) => a.on.localeCompare(b.on) || Number(!!a.e.holiday) - Number(!!b.e.holiday) || (a.e.at_time ?? '').localeCompare(b.e.at_time ?? ''))
  const list = occs
  const groups = new Map<string, Occ[]>()
  for (const o of list) {
    const k = new Date(`${o.on}T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
    groups.set(k, [...(groups.get(k) ?? []), o])
  }
  // hors ligne, un événement partagé s'ouvre en lecture seule
  const open = async (e: Row) => {
    if (e.holiday) return setPicked(e.day)
    if (!e.birthday) return nav(`/calendar/${e.id}`, { state: { from: '/calendar', root: st?.root } })
    if ((e as BirthdayEvent).friend_id === me) return nav('/settings')  // le mien : se change dans le profil
    // anniversaire : ouvre la conversation avec cet ami, pour lui souhaiter
    const { data, error } = await supabase.rpc('get_or_create_dm', { friend: (e as BirthdayEvent).friend_id })
    if (error) notify(errMsg(error)); else nav(`/c/${data}`)
  }

  return (
    <Screen header={<><BackButton to={st?.from ?? '/'} /><h1>Calendrier</h1>
      <HeaderMenu /><button className="icon-btn" onClick={() => nav('/calendar/settings')} aria-label="Réglages du calendrier"><IconGear size={22} /></button></>}>
      <div className="card cal-month" {...swipe}>
        <div className="dp-head">
          <button className="icon-btn" onClick={() => shift(-1)} aria-label="Mois précédent"><IconBack size={20} /></button>
          <b>{month.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</b>
          <button className={`cal-today${atToday ? ' off' : ''}`} onClick={goToday} disabled={atToday}>Aujourd'hui</button>
          <button className="icon-btn dp-next" onClick={() => shift(1)} aria-label="Mois suivant"><IconBack size={20} /></button>
        </div>
        <div className="dp-grid">
          {DOW.map((d, i) => <span key={i} className="dp-dow">{d}</span>)}
          {cells.map((d, i) => {
            if (!d) return null
            const under = barsAt(i)
            const dots = (byDay.get(d) ?? []).filter((e) => !under.some((b) => b.e === e))
            // points sous le trait ; au-dessus du chiffre si les deux lignes de traits sont prises
            const at = !under.length ? '' : under.some((b) => b.lane === 1) ? ' above' : ' below'
            return <button key={d} style={area(i)} className={`dp-day cal-day${d === picked ? ' on' : ''}${d === today ? ' today' : ''}${d < today ? ' past' : ''}`}
              onClick={() => setPicked(d === picked ? null : d)}>
              {Number(d.slice(8))}
              {dots.length > 0 && <span className={`cal-dots${at}`}>{dots.slice(0, 3).map((e) => <i key={e.id} style={tint(e)} className={refused(e) ? 'no' : ''} />)}</span>}
            </button>
          })}
          {bars.map((b) => <span key={`${b.e.id}-${b.week}-${b.col}`} style={{ ...area(b.week * 7 + b.col, b.len), ...tint(b.e) }} aria-hidden
            className={`cal-bar ${refused(b.e) ? 'no' : ''}${b.lane ? ' low' : ''}${b.first ? ' first' : ''}${b.last ? ' last' : ''}`} />)}
        </div>
      </div>

      {!picked && <div className="cal-filters">
        <div className="segmented share-modes">
          <button className={!past ? 'on' : ''} onClick={() => setPast(false)}>À venir</button>
          <button className={past ? 'on' : ''} onClick={() => setPast(true)}>Passés</button>
        </div>
        <button className={`pref-chip cal-month-only${monthOnly ? ' on' : ''}`} onClick={() => setMonthOnly(!monthOnly)} aria-pressed={monthOnly}>
          {month.toLocaleDateString('fr-FR', { month: 'short' })}
        </button>
      </div>}
      {picked && <div className="section-title cal-picked">
        {new Date(`${picked}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
        {wx[picked] && <button className="cal-wx" onClick={() => nav(`/meteo/${picked}`, { state: { from: `/calendar?day=${picked}` } })} aria-label="Météo du jour">
          <WeatherIcon w={wx[picked]} size={30} /></button>}
        <button className="link-btn" onClick={() => setPicked(null)}>Tout voir</button>
      </div>}

      {(list.length === 0 || (!picked && !past && !monthOnly && list.every((o) => o.e.holiday))) && (picked || past ? <p className="empty">{picked ? 'Rien ce jour-là.' : 'Aucun événement passé.'}</p>
        : <EmptyState icon={<IconCalendar size={34} />} title="Aucun événement à venir" text="Propose une sortie, un repas, un anniversaire…"
          action={<Link to="/calendar/new" className="btn primary with-icon"><IconPlus size={18} /> Proposer un événement</Link>} />)}
      {[...groups.entries()].map(([title, rows]) => (
        <div key={title} className="fade-in">
          {!picked && <div className="section-title cap">{title}</div>}
          <div className="list-card">
            {rows.map(({ e, on }) => {
              const mine = e.event_replies.find((r) => r.user_id === me)
              const yes = e.event_replies.filter((r) => r.going).length
              const d = new Date(`${on}T12:00:00`)
              // plusieurs jours : le dernier jour prend la place du jour de la semaine (avec son mois au-delà de 4 semaines, sinon « 30 → 2 » suffit)
              const end = spanOf(e) ? new Date(`${occurrenceEnd(e, on)}T12:00:00`) : null
              return (
                <button key={e.id + on} className={`settings-row event-row${mine && !mine.going ? ' refused' : ''}`} style={tint(e)} onClick={() => open(e)}>
                  <span className="event-date"><b>{d.getDate()}</b>{end
                    ? <small className="event-end">→ {end.toLocaleDateString('fr-FR', { day: 'numeric', ...(spanOf(e) >= 28 && { month: 'short' }) })}</small>
                    : <small>{d.toLocaleDateString('fr-FR', { weekday: 'short' })}</small>}</span>
                  <span className="event-main">
                    <span className="note-name">{e.title}</span>
                    <small className="muted"><Scope e={e} />{e.event_files?.length ? <span className="event-clip" aria-label="Fichier joint"><IconClip /></span> : null}{[e.birthday ? birthdayAge(e as BirthdayEvent, on) : e.repeat ? '🔁' : '', hour(e.at_time), e.place].filter(Boolean).join(' · ')}{yes ? ` · ${yes} ✓` : ''}</small>
                  </span>
                  {e.participants.length > 1 || e.conversation_id
                    ? <span className={`event-me ${mine ? (mine.going ? 'yes' : 'no') : 'wait'}`}>{mine ? (mine.going ? '✓' : '✗') : '?'}</span>
                    : null}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      <button className="fab" onClick={() => startNew(picked ?? today)} aria-label="Nouvel événement ou rappel"><IconPlus size={32} /></button>

      {form && <CreateSheet start={isNew && params.get('type') === 'rappel' ? 'reminder' : 'event'} day={isNew ? params.get('day') : picked}
        convId={isNew ? params.get('conv') : null} onClose={askClose}
        event={{
          busy,
          action: { label: busy ? (files.length ? 'Envoi des fichiers…' : 'Création…') : 'Créer', onClick: create, disabled: busy || !form.title.trim() || !form.day || (share.mode === 'conv' && !share.conv) },
          body: <EventForm value={form} onChange={setForm}>
            <NewEventFiles value={files} onChange={setFiles} shared={share.mode !== 'me'} />
            <div className="ef-card ef-share">
              <div className="ef-row"><IconUsers size={20} /><span className="ef-label">Partagé avec</span></div>
              <ShareChooser value={share} onChange={setShare} />
            </div>
          </EventForm>,
        }} />}
    </Screen>
  )
}
