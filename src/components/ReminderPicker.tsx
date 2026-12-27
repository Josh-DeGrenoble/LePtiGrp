import { useEffect, useState } from 'react'
import { IconBell, IconCheck } from './Icons'
import { notify } from './Dialog'
import { errMsg } from '../lib/supabase'
import { enablePush, pushState } from '../lib/push'
import { DEFAULT_REMIND, REMIND_UNITS, fromMinutes, toMinutes, type Remind } from '../lib/eventReminder'

/** Rappel d'un événement : interrupteur, puis « à l'heure de l'événement » et / ou « 1 jour avant » (nombre et unité modifiables) */
export function ReminderPicker({ value, onChange, timed }: { value: Remind; onChange: (r: Remind) => void; timed: boolean }) {
  const before = value?.find((m) => m > 0)
  const first = fromMinutes(before ?? 1440)
  const [n, setN] = useState(String(first.n))
  const [unit, setUnit] = useState(first.unit)
  const [pushOn, setPushOn] = useState(true)
  const on = !!value
  useEffect(() => { if (on) pushState().then((s) => setPushOn(s === 'on')).catch(() => {}) }, [on])
  // la valeur vient d'ailleurs (réglage chargé du serveur) : les champs suivent
  useEffect(() => {
    if (before && before !== toMinutes(Number(n), unit)) { const f = fromMinutes(before); setN(String(f.n)); setUnit(f.unit) }
  }, [before]) // eslint-disable-line react-hooks/exhaustive-deps

  const at0 = !!value?.includes(0)
  // plus rien de coché = rappel éteint
  const set = (zero: boolean, b: number | null) => { const r = [...(zero ? [0] : []), ...(b ? [b] : [])]; onChange(r.length ? r : null) }
  const edit = (text: string, u: number) => {
    setN(text); setUnit(u)
    if (Number(text) >= 1) set(at0, toMinutes(Number(text), u))
  }
  const tidy = () => { const f = Number(n) >= 1 ? toMinutes(Number(n), unit) / REMIND_UNITS[unit].min : 1; edit(String(f), unit) }
  const activate = async () => {
    try { await enablePush(); setPushOn(true) } catch (e) { notify(errMsg(e) === 'denied' ? 'Les notifications sont bloquées dans les réglages du téléphone.' : errMsg(e)) }
  }

  return <>
    <label className="ef-row toggle-row">
      <IconBell size={20} /><span className="ef-label">Rappel <small className="muted">pour toi seul</small></span>
      <input type="checkbox" checked={on} onChange={(e) => { if (e.target.checked) { setN('1'); setUnit(2) } onChange(e.target.checked ? DEFAULT_REMIND : null) }} />
      <span className="toggle" />
    </label>
    {on && <>
      {!pushOn && <div className="reminder-warn">Les notifications sont désactivées sur ce téléphone. <button type="button" onClick={activate}>Activer</button></div>}
      <button type="button" role="checkbox" aria-checked={at0} className="ef-row" onClick={() => set(!at0, before ?? null)}>
        <span className={`ef-check${at0 ? ' on' : ''}`}>{at0 && <IconCheck size={15} />}</span>
        <span className="ef-label">{timed ? "À l'heure de l'événement" : 'Le jour même à 9h'}</span>
      </button>
      <div className="ef-row ef-before">
        <button type="button" role="checkbox" aria-checked={!!before} aria-label="Rappel avant l'événement" className={`ef-check${before ? ' on' : ''}`}
          onClick={() => set(at0, before ? null : toMinutes(Number(n) || 1, unit))}>{!!before && <IconCheck size={15} />}</button>
        <input type="number" inputMode="numeric" min={1} value={n} aria-label="Durée" onChange={(e) => edit(e.target.value, unit)} onBlur={tidy} />
        <select className="repeat-select" value={unit} aria-label="Unité" onChange={(e) => edit(n, Number(e.target.value))}>
          {REMIND_UNITS.map((u, i) => <option key={u.one} value={i}>{Number(n) > 1 ? u.many : u.one}</option>)}
        </select>
        <span>avant{!timed && ', à 9h'}</span>
      </div>
    </>}
  </>
}
