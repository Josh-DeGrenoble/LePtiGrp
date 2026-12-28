import { linkify } from '../lib/linkify'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton, goBack, toolBack } from '../components/BackButton'
import { HeaderMenu } from '../components/HeaderMenu'
import { Sheet, SheetAction, SheetButton } from '../components/Sheet'
import { FullSheet } from '../components/FullSheet'
import { ReminderPicker } from '../components/ReminderPicker'
import { remindLabel, saveReminder, useReminder, type Remind } from '../lib/eventReminder'
import { Avatar } from '../components/Avatar'
import { EventForm, type EventFields } from '../components/EventForm'
import { ask, notify } from '../components/Dialog'
import { ShareTool } from '../components/ShareTool'
import { IconBell, IconCalendar, IconNext, IconTrash } from '../components/Icons'
import { supabase, errMsg, type CalEvent, type EventReply, liveChannel, onResubscribe } from '../lib/supabase'
import { readCache, writeCache, useOnResume, useOnline } from '../lib/network'
import { dbWrite, flushWrites } from '../lib/offlineDb'
import { useMe } from '../lib/auth'
import { OfflineBanner, OfflineLocked } from '../components/OfflineLocked'
import { EventFiles } from '../components/EventFiles'
import { eventWhen, repeatLabel, usePeople, forgetTool } from '../lib/tools'
import { addToPhoneCalendar, getAutoPhoneCal } from '../lib/phoneCalendar'
import { DispoBar, HoursSheet } from '../components/EventDispo'
import { spanLabel, toMin } from '../lib/dispo'

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Un événement du calendrier : je viens / je ne viens pas, et la réponse de chacun */
export default function EventPage() {
  const { id = '' } = useParams()
  const me = useMe()
  const nav = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from
  // pas encore ouvert : la ligne gardée par la liste du calendrier suffit pour l'afficher hors ligne
  const listed = () => readCache<(CalEvent & { event_replies?: Omit<EventReply, 'event_id'>[] })[]>('calendar', []).find((e) => e.id === id)
  const [ev, setEv] = useState<CalEvent | null>(() => {
    const c = readCache<CalEvent | null>(`event:${id}`, null)
    if (c) return c
    const l = listed(); if (!l) return null
    const { event_replies: _r, event_files: _f, ...e } = l as CalEvent & { event_replies?: unknown; event_files?: unknown }
    return e
  })
  const backTo = toolBack(from, ev?.conversation_id)
  const [replies, setReplies] = useState<EventReply[]>(() => readCache<EventReply[] | null>(`event-replies:${id}`, null)
    ?? (listed()?.event_replies ?? []).filter((r) => r.user_id).map((r) => ({ ...r, event_id: id })))
  const [missing, setMissing] = useState(false)
  const online = useOnline()
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState<EventFields>({ title: '', day: null, end: null, time: '', place: '', repeat: null, until: null, notes: '', flex: false, birthday: false, remind: null })
  const people = usePeople(ev)
  const [remind, setRemind] = useReminder(id, me)
  const [remindForm, setRemindForm] = useState<{ v: Remind } | null>(null)

  const load = async () => {
    await flushWrites()
    supabase.from('events').select('*').eq('id', id).maybeSingle().then(({ data, error }) => {
      if (data) { setEv(data); writeCache(`event:${id}`, data); setMissing(false) } else if (!error) setMissing(true)
    })
    supabase.from('event_replies').select('*').eq('event_id', id).then(({ data }) => {
      if (data) { setReplies(data); writeCache(`event-replies:${id}`, data) }
    })
  }
  useEffect(() => {
    load()
    const ch = liveChannel(`event-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_replies', filter: `event_id=eq.${id}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${id}` }, load)
      .subscribe(onResubscribe(load))
    return () => { supabase.removeChannel(ch) }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useOnResume(load)

  // gardé sur le téléphone (réponse hors ligne comprise), aussi dans la liste du calendrier
  useEffect(() => {
    writeCache(`event-replies:${id}`, replies)
    const cal = readCache<{ id: string }[]>('calendar', [])
    if (cal.some((e) => e.id === id)) writeCache('calendar', cal.map((e) => (e.id === id ? { ...e, event_replies: replies } : e)))
  }, [id, replies])
  const mine = replies.find((r) => r.user_id === me)
  const [hours, setHours] = useState(false)
  // flex : from / to = mes heures (« 19:00 ») ; going null = effacer ma réponse
  const answer = async (going: boolean | null, from: string | null = null, to: string | null = null) => {
    const prev = replies
    setHours(false)
    // retoucher sa réponse l'annule (sauf « je viens » avec des heures : on les change)
    if (going == null || (mine?.going === going && !from && !to)) {
      setReplies(replies.filter((r) => r.user_id !== me))
      // ma réponse = ma ligne à moi : sans réseau, elle part au retour du réseau
      const { error } = await dbWrite({ table: 'event_replies', op: 'delete', match: { event_id: id, user_id: me } })
      if (error) { setReplies(prev); notify(errMsg(error)) }
      return
    }
    // option de Calendrier > Réglages : « Je viens » ouvre l'ajout au calendrier du téléphone (avant tout await, sinon bloqué)
    const auto = getAutoPhoneCal()
    if (going && auto && ev) addToPhoneCalendar(ev, auto)
    const times = from || to ? { from_time: going ? from : null, to_time: going ? to : null } : ev?.flex ? { from_time: null, to_time: null } : {}
    setReplies([...replies.filter((r) => r.user_id !== me), { event_id: id, user_id: me, going, ...times }])
    const { error } = await dbWrite({ table: 'event_replies', op: 'upsert', values: { event_id: id, user_id: me, going, ...times }, onConflict: 'event_id,user_id' })
    if (error) { setReplies(prev); notify(errMsg(error)) }
  }

  const fieldsOf = (e: NonNullable<typeof ev>): EventFields => ({ title: e.title, day: new Date(`${e.day}T00:00:00`), end: e.end_day ? new Date(`${e.end_day}T00:00:00`) : null, time: e.at_time?.slice(0, 5) ?? '', place: e.place ?? '', repeat: e.repeat ?? null, until: e.repeat_until ?? null, notes: e.notes ?? '', flex: !!e.flex, birthday: !!e.is_birthday, remind })
  const startEdit = () => {
    if (!ev) return
    setForm(fieldsOf(ev))
    setEditing(true)
  }
  const stopEdit = async () => {
    if (!ev || JSON.stringify(form) === JSON.stringify(fieldsOf(ev)) || await ask('Abandonner tes modifications ?')) setEditing(false)
  }
  const save = async () => {
    const patch = { title: form.title.trim(), day: ymd(form.day!), ...((form.end || ev?.end_day) && { end_day: form.end ? ymd(form.end) : null }), at_time: form.time || null, place: form.place.trim() || null, repeat: form.repeat, repeat_until: form.repeat ? form.until : null,
      // notes (event-notes.sql) : envoyées seulement si remplies ou déjà là (base pas encore à jour = pas d'erreur)
      ...((form.notes.trim() || ev?.notes) && { notes: form.notes.trim() || null }),
      ...((form.flex || ev?.flex) && { flex: form.flex }),
      ...((form.birthday || ev?.is_birthday) && { is_birthday: form.birthday }) }
    const { error } = await dbWrite({ table: 'events', op: 'update', values: patch, match: { id } })
    if (error) return notify(errMsg(error))
    setEv((e) => { const n = e && { ...e, ...patch }; writeCache(`event:${id}`, n); return n }); setEditing(false)
    if (JSON.stringify(form.remind) !== JSON.stringify(remind)) await storeRemind(form.remind)
  }
  const storeRemind = async (r: Remind) => {
    const prev = remind
    setRemind(r)
    const err = await saveReminder(id, me, r)
    if (err) { setRemind(prev); notify(errMsg(err)) }
  }
  const destroy = async () => {
    if (!(await ask('Supprimer cet événement pour tout le monde ?'))) return
    const { error } = await dbWrite({ table: 'events', op: 'delete', match: { id } })
    if (error) return notify(errMsg(error))
    forgetTool('calendar', id)
    goBack(nav, backTo)
  }

  const shared = !!ev && (!!ev.conversation_id || ev.participants.length > 1)
  // partagé et sans réseau : lecture seule (les autres peuvent le modifier en même temps)
  const ro = !online && shared
  const status = (uid: string) => replies.find((r) => r.user_id === uid)
  const yes = people.filter((p) => status(p.id)?.going)
  const no = people.filter((p) => status(p.id)?.going === false)
  const wait = people.filter((p) => !status(p.id))

  return (
    <Screen header={<><BackButton to={backTo} /><h1>Événement</h1><HeaderMenu convId={ev?.conversation_id ?? undefined} /></>}>
      {missing ? <p className="empty">Cet événement n'existe plus ou tu n'y as plus accès.</p> : !online && !ev ? <OfflineLocked /> : ev && <>
        {ro && <OfflineBanner />}
        <button className="card event-head" onClick={ro ? undefined : startEdit}>
          <span className="event-head-icon"><IconCalendar size={22} /></span>
          <span>
            <b>{ev.title}</b>
            <span className="muted">{eventWhen(ev.day, ev.at_time, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }, ev.end_day)}</span>
            {ev.repeat && <span className="muted">{ev.is_birthday ? '🎁 Anniversaire · ' : '🔁 '}{repeatLabel(ev)}</span>}
            {ev.place && <span className="muted">📍 {linkify(ev.place, 'p', true)}</span>}
          </span>
        </button>

        {ev.notes && <button className="card event-notes" onClick={ro ? undefined : startEdit}>
          <span className="section-title">Notes</span>
          <span className="event-notes-text">{linkify(ev.notes, 'n', true)}</span>
        </button>}

        {shared && <>
          <div className="event-answer">
            <button className={`btn wide${mine?.going ? ' primary' : ''}`} onClick={() => (ev.flex ? setHours(true) : answer(true))}>
              ✓ Je viens{ev.flex && mine?.going && (mine.from_time || mine.to_time) ? ` ${spanLabel(toMin(mine.from_time), toMin(mine.to_time))}` : ''}</button>
            <button className={`btn wide${mine?.going === false ? ' danger-btn' : ''}`} onClick={() => answer(false)}>✗ Je ne viens pas</button>
          </div>
          {ev.flex && <div className="card dispo-card"><DispoBar yes={yes.map((p) => ({ id: p.id, name: p.display_name, from: toMin(status(p.id)?.from_time), to: toMin(status(p.id)?.to_time) }))} /></div>}
          {([['Viennent', yes, 'yes'], ['Ne viennent pas', no, 'no'], ['Pas encore répondu', wait, 'wait']] as const).map(([label, list, k]) => list.length > 0 && (
            <div key={k}>
              <div className="section-title">{label} ({list.length})</div>
              <div className="list-card">
                {list.map((p) => (
                  <div key={p.id} className="settings-row event-person">
                    <Avatar name={p.display_name} url={p.avatar_url} size={32} />
                    <span>{p.id === me ? 'Moi' : p.display_name}{ev.flex && k === 'yes' && (status(p.id)?.from_time || status(p.id)?.to_time) && <small className="muted"> {spanLabel(toMin(status(p.id)?.from_time), toMin(status(p.id)?.to_time))}</small>}</span>
                    <span className={`event-me ${k}`}>{k === 'yes' ? '✓' : k === 'no' ? '✗' : '?'}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </>}

        <button className="card event-remind" onClick={() => setRemindForm({ v: remind })}>
          <IconBell size={20} /><span><b>Mon rappel</b><small className="muted">{remindLabel(remind, !!ev.at_time && !ev.flex)}</small></span><IconNext size={18} />
        </button>

        {/* hors ligne : seulement les fichiers déjà ouverts sur ce téléphone (gardés en cache) */}
        <EventFiles eventId={id} me={me} people={people} shared={shared} offline={ro} />

        <button className="btn wide add-file" onClick={() => setAdding(true)}><IconCalendar size={18} /> Ajouter à mon calendrier</button>
        {ev.conversation_id && <button className="btn wide" onClick={() => nav(`/c/${ev.conversation_id}`)}>Voir dans la conversation</button>}
        {!ro && <>
          <ShareTool kind="calendar" item={ev} me={me} onShared={(patch) => setEv((e) => { const n = e && { ...e, ...patch }; if (n) writeCache(`event:${id}`, n); return n })} />
          <button className="settings-row danger note-delete" onClick={destroy}><IconTrash /><span>Supprimer l'événement</span></button>
        </>}
      </>}

      {ev && <HoursSheet open={hours} onClose={() => setHours(false)} mine={mine} onSave={answer}
        suggest={replies.map((r) => r.from_time?.slice(0, 5)).filter((t): t is string => !!t).sort()[0] ?? null} />}
      <Sheet open={adding} onClose={() => setAdding(false)} title="Ajouter à mon calendrier">
        <p className="muted small" style={{ margin: '0 4px 8px' }}>L'appli calendrier s'ouvre : il reste à confirmer l'ajout.</p>
        {ev && <>
          <SheetButton onClick={() => { addToPhoneCalendar(ev, 'google'); setAdding(false) }}>Google Agenda</SheetButton>
          <SheetButton onClick={() => { addToPhoneCalendar(ev, 'ics'); setAdding(false) }}>Autre agenda (fichier .ics)</SheetButton>
        </>}
      </Sheet>

      <Sheet open={!!remindForm} onClose={() => setRemindForm(null)} title="Mon rappel" form>
        {remindForm && ev && <>
          <div className="ef-card"><ReminderPicker value={remindForm.v} onChange={(v) => setRemindForm({ v })} timed={!!ev.at_time && !ev.flex} /></div>
          <SheetAction onClick={() => { storeRemind(remindForm.v); setRemindForm(null) }}>Enregistrer</SheetAction>
        </>}
      </Sheet>

      <FullSheet open={editing} onClose={stopEdit} title="Modifier l'événement"
        action={{ label: 'Enregistrer', onClick: save, disabled: !form.title.trim() || !form.day }}>
        <EventForm value={form} onChange={setForm} />
      </FullSheet>
    </Screen>
  )
}
