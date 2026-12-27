import { useSwipeX } from '../lib/swipeX'
import { useState, type ReactNode } from 'react'
import { LimitedInput } from './LimitedInput'
import { DatePicker } from './DatePicker'
import { IconBack, IconCalendar, IconClock, IconGift, IconPencil, IconPinMap, IconRepeat } from './Icons'
import { ReminderPicker } from './ReminderPicker'
import type { Remind } from '../lib/eventReminder'
import { REPEATS } from '../lib/tools'
import type { Repeat } from '../lib/supabase'

export type EventFields = { title: string; day: Date | null; end: Date | null; time: string; place: string; repeat: Repeat | null; until: string | null; notes: string
  /** chacun ses heures : pas d'heure fixe, chacun dit de quelle heure à quelle heure il vient */
  flex: boolean
  /** anniversaire (seulement si répété chaque année) : prend la couleur des anniversaires */
  birthday: boolean
  /** mon rappel (chacun le sien) : minutes avant, null = aucun */
  remind: Remind }

const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const monday = (d: Date) => { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const same = (a: Date | null, b: Date) => !!a && +startOfDay(a) === +b
const short = (d: Date) => d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })

/**
 * Formulaire d'un événement : nom, semaine sur une ligne (flèches, ou calendrier complet),
 * « Plusieurs jours » (1er toucher = début, toucher un jour après = fin),
 * heure (champ natif, comme dans les comptes), récurrence en liste déroulante, rappel, lieu, notes ; en blocs, dans <FullSheet>.
 */
export function EventForm({ value, onChange, children }: { value: EventFields; onChange: (v: EventFields) => void; children?: ReactNode }) {
  const today = startOfDay(new Date())
  const [week, setWeek] = useState(() => monday(value.day ?? today))
  const [full, setFull] = useState(false)
  const [reset, setReset] = useState(0)  // « Aujourd'hui » ramène aussi le grand calendrier au mois en cours
  const [multi, setMulti] = useState(!!value.end)
  const set = (p: Partial<EventFields>) => onChange({ ...value, ...p })
  const days = Array.from({ length: 7 }, (_, i) => new Date(week.getFullYear(), week.getMonth(), week.getDate() + i))
  const shift = (n: number) => setWeek(new Date(week.getFullYear(), week.getMonth(), week.getDate() + 7 * n))
  const swipe = useSwipeX(() => shift(-1), () => shift(1), { canPrev: +week > +monday(today) })
  const pick = (d: Date) => {
    // plusieurs jours : un jour après le début = la fin ; avant (ou le début lui-même) = nouveau début
    if (multi && value.day && +d > +startOfDay(value.day)) set({ end: same(value.end, d) ? null : d })
    else set({ day: d, end: value.end && +d < +startOfDay(value.end) ? value.end : null })
    setWeek(monday(d))
  }
  const inRange = (d: Date) => multi && !!value.day && !!value.end && +d > +startOfDay(value.day) && +d < +startOfDay(value.end)
  const toggleMulti = () => { if (multi) set({ end: null }); setMulti(!multi) }
  const month = days[3].toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })

  const timed = !!value.time && !value.flex

  return (
    <div className="event-form">
      <LimitedInput placeholder="Nom de l'événement" value={value.title} max={100} onChange={(e) => set({ title: e.target.value })} />

      <div className="ef-card">
        <div className="week-head">
          {full ? <b className="plain">{multi && value.day ? 'Choisis le dernier jour' : 'Choisis le jour'}</b> : <b>{month}</b>}
          {(full || +week !== +monday(today)) && <button type="button" className="link-btn week-today" onClick={() => { setWeek(monday(today)); setReset((n) => n + 1) }}>Aujourd'hui</button>}
          <button type="button" className={`link-btn week-expand${full ? ' on' : ''}`} onClick={() => setFull(!full)}>
            <IconCalendar size={16} /> {full ? 'Semaine' : 'Mois'}
          </button>
        </div>
        {full
          ? <DatePicker key={reset} value={[value.day, value.end].filter((d): d is Date => !!d)} onChange={(d) => { if (d[0]) { pick(d[0]); if (!multi || (value.day && +d[0] > +startOfDay(value.day))) setFull(false) } }} max={1} single />
          : <div className="week-strip" {...swipe}>
              <button type="button" className="icon-btn" onClick={() => shift(-1)} disabled={+week <= +monday(today)} aria-label="Semaine précédente"><IconBack size={18} /></button>
              {days.map((d, i) => (
                <button type="button" key={i} disabled={d < today}
                  className={`week-day${same(value.day, d) || same(value.end, d) ? ' on' : ''}${inRange(d) ? ' range' : ''}${+d === +today ? ' today' : ''}`} onClick={() => pick(d)}>
                  <small>{DOW[i]}</small><b>{d.getDate()}</b>
                </button>
              ))}
              <button type="button" className="icon-btn dp-next" onClick={() => shift(1)} aria-label="Semaine suivante"><IconBack size={18} /></button>
            </div>}

        {/* les 3 choix sur une seule ligne, même à 320 px */}
        <div className="ef-modes">
          <button type="button" className={`pref-chip${multi ? ' on' : ''}`} onClick={toggleMulti} aria-pressed={multi}>Plusieurs jours</button>
          <span className="ef-modes-sep" />
          <button type="button" className={`pref-chip${!value.flex ? ' on' : ''}`} aria-pressed={!value.flex} onClick={() => set({ flex: false })}>Heure fixe</button>
          <button type="button" className={`pref-chip${value.flex ? ' on' : ''}`} aria-pressed={value.flex} onClick={() => set({ flex: true, time: '' })}>Heures libres</button>
        </div>
        {multi && <p className="muted small ef-hint">{value.day && value.end ? `Du ${short(value.day)} au ${short(value.end)}` : value.day ? 'Touche le dernier jour' : 'Touche le premier jour'}</p>}
        {value.flex && <p className="muted small ef-hint">Chacun indique de quelle heure à quelle heure il est là.</p>}

        {!value.flex && <label className="ef-row">
          <IconClock size={20} /><span className="ef-label">Heure</span>
          <input type="time" value={value.time} onChange={(e) => set({ time: e.target.value })} aria-label="Heure (facultatif)" />
        </label>}
        <label className="ef-row">
          <IconRepeat size={20} /><span className="ef-label">Répéter</span>
          <select className="repeat-select" value={value.repeat ?? ''} aria-label="Récurrence"
            onChange={(e) => set({ repeat: (e.target.value || null) as Repeat | null, ...(!e.target.value && { until: null }), ...(e.target.value !== 'year' && { birthday: false }) })}>
            <option value="">Une fois</option>
            {REPEATS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        </label>
        {value.repeat === 'year' && <label className="ef-row toggle-row">
          <IconGift size={20} /><span className="ef-label">Anniversaire</span>
          <input type="checkbox" checked={value.birthday} onChange={(e) => set({ birthday: e.target.checked, ...(e.target.checked && { until: null }) })} />
          <span className="toggle" />
        </label>}
        {/* un anniversaire n'a pas de fin */}
        {value.repeat && !value.birthday && <label className="ef-row">
          <span className="ef-label muted">Jusqu'au (facultatif)</span>
          <input type="date" value={value.until ?? ''} min={value.day ? ymd(value.day) : undefined} onChange={(e) => set({ until: e.target.value || null })} />
        </label>}
      </div>

      <div className="ef-card"><ReminderPicker value={value.remind} onChange={(remind) => set({ remind })} timed={timed} /></div>

      <div className="ef-card">
        <label className="ef-row ef-text"><IconPinMap size={20} />
          <LimitedInput placeholder="Lieu (facultatif)" value={value.place} max={100} onChange={(e) => set({ place: e.target.value })} /></label>
        <label className="ef-row ef-text"><IconPencil size={20} />
          <textarea rows={2} maxLength={2000} placeholder="Notes : à apporter, code de la porte… (facultatif)"
            value={value.notes} onChange={(e) => set({ notes: e.target.value })} /></label>
      </div>
      {children}
    </div>
  )
}
