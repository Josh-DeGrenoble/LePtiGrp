import { useEffect, useState } from 'react'
import { Sheet } from './Sheet'
import { IconClock } from './Icons'
import { whenLabel } from '../lib/scheduled'

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
const at = (days: number, h: number, m = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, m, 0, 0); return d }

/** Raccourcis : dans 1 h, ce soir (si pas déjà le soir), demain matin, demain soir */
function presets(): { label: string; d: Date }[] {
  const now = new Date()
  const inHour = new Date(Math.ceil((now.getTime() + 3600e3) / 300e3) * 300e3)  // arrondi aux 5 min
  const out = [{ label: 'Dans 1 heure', d: inHour }]
  if (now.getHours() < 19) out.push({ label: 'Ce soir', d: at(0, 20) })
  out.push({ label: 'Demain matin', d: at(1, 9) }, { label: 'Demain soir', d: at(1, 20) })
  return out
}

/** Choisir quand un message part : raccourcis, ou date + heure au choix */
export function ScheduleSheet({ open, onClose, preview, initial, onPick, action = 'Programmer' }: {
  open: boolean; onClose: () => void; preview?: string; initial?: string
  onPick: (d: Date) => Promise<void> | void; action?: string
}) {
  const [picked, setPicked] = useState<Date | null>(null)
  const [day, setDay] = useState('')
  const [time, setTime] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    const d = initial ? new Date(initial) : at(1, 9)
    setPicked(initial ? d : null); setDay(ymd(d)); setTime(hm(d)); setBusy(false)
  }, [open, initial])
  const custom = day && time ? new Date(`${day}T${time}`) : null
  const chosen = picked ?? custom
  const valid = !!chosen && !isNaN(+chosen) && chosen.getTime() > Date.now() + 30e3
  const go = async () => {
    if (!valid || busy) return
    setBusy(true)
    try { await onPick(chosen!) } finally { setBusy(false) }
  }
  return (
    <Sheet open={open} onClose={onClose} title={action === 'Programmer' ? "Programmer l'envoi" : "Changer l'heure"}>
      {preview && <div className="sched-preview">{preview}</div>}
      <div className="sched-presets">
        {presets().map((p) => {
          const on = !!picked && +picked === +p.d
          return <button key={p.label} className={`sched-chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setPicked(on ? null : p.d)}>
            <b>{p.label}</b><small>{whenLabel(p.d)}</small>
          </button>
        })}
      </div>
      <div className={`sched-custom${picked ? ' dim' : ''}`} onPointerDown={() => setPicked(null)}>
        <span className="sgroup-title">Ou le</span>
        <div className="sched-inputs">
          <input type="date" value={day} min={ymd(new Date())} onChange={(e) => { setPicked(null); setDay(e.target.value) }} aria-label="Jour" />
          <input type="time" value={time} onChange={(e) => { setPicked(null); setTime(e.target.value) }} aria-label="Heure" />
        </div>
      </div>
      <button className="btn primary wide with-icon sched-go" disabled={!valid || busy} onClick={go}>
        <IconClock size={18} /> {busy ? '…' : valid ? `${action} : ${whenLabel(chosen!)}` : 'Choisis un moment à venir'}
      </button>
    </Sheet>
  )
}
