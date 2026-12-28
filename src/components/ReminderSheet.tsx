import { useEffect, useState } from 'react'
import { FullSheet } from './FullSheet'
import { LimitedInput } from './LimitedInput'
import { IconBell, IconCalendar, IconClock, IconClose, IconNext, IconPencil } from './Icons'
import { WeekPicker } from './WeekPicker'
import { notify } from './Dialog'
import { errMsg } from '../lib/supabase'
import { addReminder, cancelReminder, localReminders, syncReminders, type LocalReminder } from '../lib/reminders'
import { momentLabel, reminderMoments } from '../lib/reminderMoments'
import { ymdOf } from '../lib/tools'
import { enablePush, pushState } from '../lib/push'

const isDelay = (key: string | null) => key === '10min' || key === '1h'
const tomorrow = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) }

/** Écran « Nouveau rappel » : un texte, un moment tout prêt (ou un jour et une heure), reçu en notification par soi seul */
export function ReminderSheet({ open, onClose, convId, day }: { open: boolean; onClose: () => void; convId?: string; day?: string }) {
  // jour proposé (widget Android) : le matin de ce jour ; aujourd'hui ou passé = aucun moment choisi
  const later = !!day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day > ymdOf(new Date())
  const [message, setMessage] = useState('')
  const [pick, setPick] = useState<string | null>(later ? 'at' : null)  // clé d'un moment, ou « at » = jour et heure au choix
  const [fixed, setFixed] = useState<Date | null>(null)  // « ce soir » touché à 19:29 reste ce soir, même quand la case devient « demain soir »
  const [picker, setPicker] = useState(later)
  const [date, setDate] = useState<Date | null>(() => later ? new Date(`${day}T00:00`) : tomorrow())
  const [time, setTime] = useState('09:00')
  const [now, setNow] = useState(() => new Date())
  const [upcoming, setUpcoming] = useState<LocalReminder[]>(() => localReminders())
  const [pushOn, setPushOn] = useState(true)

  const future = (l: LocalReminder[]) => l.filter((r) => Date.parse(r.remind_at) > Date.now()).sort((a, b) => a.remind_at.localeCompare(b.remind_at))
  const load = () => { setUpcoming(future(localReminders())); syncReminders().then((l) => setUpcoming(future(l))).catch(() => {}) }
  useEffect(() => {
    if (!open) return
    load(); setNow(new Date())
    // les heures affichées (« dans 10 min ») suivent l'horloge
    const t = setInterval(() => setNow(new Date()), 10e3)
    pushState().then((s) => setPushOn(s === 'on')).catch(() => {})
    return () => clearInterval(t)
  }, [open])

  const moments = reminderMoments(now)
  const custom = date && time ? new Date(`${ymdOf(date)}T${time}`) : null
  const chosenAt = (at: Date) => pick === 'at' ? custom : isDelay(pick) ? reminderMoments(at).find((m) => m.key === pick)!.date : pick ? fixed : null
  const chosen = chosenAt(now)
  const ok = !!chosen && +chosen > +now

  const save = async () => {
    const at = chosenAt(new Date())  // recalculé à l'appui : « dans 10 min » part de maintenant
    if (!message.trim() || !at || +at <= Date.now()) return
    const p = addReminder({ message: message.trim(), remind_at: at.toISOString(), conversation_id: convId ?? null })
    setMessage(''); setPick(null); setPicker(false); setUpcoming(future(localReminders()))
    await p; setUpcoming(future(localReminders()))
  }
  const cancel = async (r: LocalReminder) => {
    setUpcoming((l) => l.filter((x) => x.client_id !== r.client_id))
    await cancelReminder(r)
  }
  const activate = async () => {
    try { await enablePush(); setPushOn(true) } catch (e) { notify(errMsg(e) === 'denied' ? 'Les notifications sont bloquées dans les réglages du téléphone.' : errMsg(e)) }
  }

  const label = !chosen ? (pick === 'at' ? "Choisis le jour et l'heure" : 'Choisis un moment') : ok ? `Me rappeler ${momentLabel(chosen, now)}` : 'Choisis un moment à venir'

  return (
    <FullSheet open={open} onClose={onClose} title="Nouveau rappel" autoFocus action={{ label, onClick: save, disabled: !ok || !message.trim() }}>
      <div className="reminder-form">
        {!pushOn && <div className="reminder-warn">Les notifications sont désactivées sur ce téléphone. <button type="button" onClick={activate}>Activer</button></div>}
        <LimitedInput className="reminder-title" max={200} placeholder="Me rappeler de…" value={message} onChange={(e) => setMessage(e.target.value)} />
        <div className="reminder-moments">
          {moments.map((m) => {
            const on = pick === m.key && +m.date === +chosen!
            return <button type="button" key={m.key} className={`reminder-moment${on ? ' on' : ''}`} aria-pressed={on}
              onClick={() => { setPick(on ? null : m.key); setFixed(m.date); setPicker(false) }}><b>{m.label}</b><small>{m.hint}</small></button>
          })}
          <button type="button" className={`reminder-moment wide${pick === 'at' ? ' on' : ''}`} aria-pressed={pick === 'at'} aria-expanded={picker}
            onClick={() => { setPicker(pick !== 'at' || !picker); setPick('at') }}>
            <IconCalendar size={20} />
            <b>{pick === 'at' && custom ? custom.toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : "Choisir le jour et l'heure"}</b>
            {pick === 'at' ? <IconPencil size={18} /> : <IconNext size={18} />}
          </button>
        </div>
        {picker && <div className="ef-card">
          <WeekPicker value={date} onChange={setDate} />
          <label className="ef-row reminder-time">
            <IconClock size={20} /><span className="ef-label">Heure</span>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Heure" />
          </label>
        </div>}

        {upcoming.length > 0 && <div>
          <div className="section-title">À venir</div>
          <div className="ef-card">
            {upcoming.map((r) => (
              <div key={r.client_id} className="ef-row">
                <IconBell size={20} />
                <div className="ef-label"><div className="reminder-msg">{r.message}</div><small className="muted">{momentLabel(new Date(r.remind_at), now).replace(/^à/, "aujourd'hui à")}</small></div>
                <button type="button" className="icon-btn" onClick={() => cancel(r)} aria-label="Annuler le rappel"><IconClose /></button>
              </div>
            ))}
          </div>
        </div>}
      </div>
    </FullSheet>
  )
}
