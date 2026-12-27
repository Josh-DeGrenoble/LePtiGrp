import { useEffect, useState } from 'react'
import { Sheet } from './Sheet'
import { LimitedInput } from './LimitedInput'
import { IconClose } from './Icons'
import { notify } from './Dialog'
import { errMsg } from '../lib/supabase'
import { addReminder, cancelReminder, localReminders, syncReminders, type LocalReminder } from '../lib/reminders'
import { ymdOf } from '../lib/tools'
import { enablePush, pushState } from '../lib/push'

const UNITS = [{ label: 'min', ms: 60e3 }, { label: 'heures', ms: 3600e3 }, { label: 'jours', ms: 86400e3 }]
const QUICK = [1, 2, 3, 5, 10, 30]  // remplit le nombre ; l'unité reste celle choisie au-dessus
const when = (d: Date) => d.toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Pop-up « Notification » : programmer un rappel pour soi, reçu en notification à l'heure choisie */
export function ReminderSheet({ open, onClose, convId, day }: { open: boolean; onClose: () => void; convId?: string; day?: string }) {
  // jour proposé (widget Android) : le matin de ce jour ; aujourd'hui ou passé = « Dans… » comme d'habitude
  const later = !!day && /^\d{4}-\d{2}-\d{2}$/.test(day) && day > ymdOf(new Date())
  const [message, setMessage] = useState('')
  const [mode, setMode] = useState<'in' | 'at'>(later ? 'at' : 'in')
  const [n, setN] = useState('30')
  const [unit, setUnit] = useState(0)
  const [at, setAt] = useState(later ? `${day}T09:00` : '')
  const [upcoming, setUpcoming] = useState<LocalReminder[]>(() => localReminders())
  const [pushOn, setPushOn] = useState(true)

  const future = (l: LocalReminder[]) => l.filter((r) => Date.parse(r.remind_at) > Date.now()).sort((a, b) => a.remind_at.localeCompare(b.remind_at))
  const load = () => { setUpcoming(future(localReminders())); syncReminders().then((l) => setUpcoming(future(l))).catch(() => {}) }
  useEffect(() => {
    if (!open) return
    load()
    pushState().then((s) => setPushOn(s === 'on'))
  }, [open])

  const date = mode === 'in' ? (Number(n) > 0 ? new Date(Date.now() + Number(n) * UNITS[unit].ms) : null) : at ? new Date(at) : null
  const valid = !!message.trim() && !!date && date.getTime() > Date.now()

  const save = async () => {
    if (!valid) return
    const p = addReminder({ message: message.trim(), remind_at: date!.toISOString(), conversation_id: convId ?? null })
    setMessage(''); setUpcoming(future(localReminders()))
    await p; setUpcoming(future(localReminders()))
  }
  const cancel = async (r: LocalReminder) => {
    setUpcoming((l) => l.filter((x) => x.client_id !== r.client_id))
    await cancelReminder(r)
  }
  const activate = async () => {
    try { await enablePush(); setPushOn(true) } catch (e) { notify(errMsg(e) === 'denied' ? 'Les notifications sont bloquées dans les réglages du téléphone.' : errMsg(e)) }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Rappel" form autoFocus>
      {!pushOn && <div className="reminder-warn">Les notifications sont désactivées sur ce téléphone. <button onClick={activate}>Activer</button></div>}
      <LimitedInput max={200} placeholder="Message du rappel" value={message} onChange={(e) => setMessage(e.target.value)} />
      <div className="segmented reminder-mode">
        <button className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>Dans…</button>
        <button className={mode === 'at' ? 'on' : ''} onClick={() => setMode('at')}>Le…</button>
      </div>
      {mode === 'in' ? <>
        <div className="reminder-in">
          <input type="number" inputMode="numeric" min={1} value={n} onChange={(e) => setN(e.target.value)} aria-label="Durée" />
          <div className="segmented">
            {UNITS.map((u, i) => <button key={u.label} className={unit === i ? 'on' : ''} onClick={() => setUnit(i)}>{u.label}</button>)}
          </div>
        </div>
        <div className="chip-row">
          {QUICK.map((q) => (
            <button key={q} className={`chip quick${Number(n) === q ? ' on' : ''}`} onClick={() => setN(String(q))}>{q}</button>
          ))}
        </div>
      </> : <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} aria-label="Date et heure" />}
      <p className="reminder-when">{date && date.getTime() > Date.now() ? `Notification le ${when(date)}` : 'Choisis un moment à venir'}</p>
      <button className="btn primary wide" disabled={!valid} onClick={save}>Programmer</button>

      {upcoming.length > 0 && <>
        <div className="sheet-section">À venir</div>
        {upcoming.map((r) => (
          <div key={r.client_id} className="reminder-row">
            <div><div className="reminder-msg">{r.message}</div><small>{when(new Date(r.remind_at))}</small></div>
            <button className="icon-btn" onClick={() => cancel(r)} aria-label="Annuler le rappel"><IconClose /></button>
          </div>
        ))}
      </>}
    </Sheet>
  )
}
