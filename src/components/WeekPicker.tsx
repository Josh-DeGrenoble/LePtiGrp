import { useRef, useState } from 'react'
import { DatePicker } from './DatePicker'
import { IconBack, IconCalendar } from './Icons'

const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const monday = (d: Date) => { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
const same = (a: Date | null, b: Date) => !!a && +startOfDay(a) === +b

/**
 * Choix d'un jour comme dans les événements : une semaine sur une ligne (flèches ou glisser),
 * « Mois » ouvre le grand calendrier, « Aujourd'hui » revient à la semaine en cours. Pas de jour passé.
 */
export function WeekPicker({ value, onChange }: { value: Date | null; onChange: (d: Date | null) => void }) {
  const today = startOfDay(new Date())
  const [week, setWeek] = useState(() => monday(value ?? today))
  const [full, setFull] = useState(false)
  const [reset, setReset] = useState(0)
  const days = Array.from({ length: 7 }, (_, i) => new Date(week.getFullYear(), week.getMonth(), week.getDate() + i))
  const shift = (n: number) => {
    const w = new Date(week.getFullYear(), week.getMonth(), week.getDate() + 7 * n)
    if (+w >= +monday(today)) setWeek(w)
  }
  const pick = (d: Date) => { onChange(same(value, d) ? null : d); setWeek(monday(d)) }
  const month = days[3].toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
  // glisser la semaine à gauche / à droite
  const touch = useRef<{ x: number; y: number } | null>(null)

  return (
    <div className="week-picker">
      <div className="week-head">
        {full ? <b className="plain">Choisis le jour</b> : <b>{month}</b>}
        {(full || +week !== +monday(today)) && <button type="button" className="link-btn week-today" onClick={() => { setWeek(monday(today)); setReset((n) => n + 1) }}>Aujourd'hui</button>}
        <button type="button" className={`link-btn week-expand${full ? ' on' : ''}`} onClick={() => setFull(!full)}>
          <IconCalendar size={16} /> {full ? 'Semaine' : 'Mois'}
        </button>
      </div>
      {full
        ? <DatePicker key={reset} value={value ? [value] : []} onChange={(d) => { if (d[0]) { pick(d[0]); setFull(false) } }} max={1} single />
        : <div className="week-strip"
            onTouchStart={(e) => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }}
            onTouchEnd={(e) => {
              const t = touch.current; touch.current = null
              if (!t) return
              const dx = e.changedTouches[0].clientX - t.x, dy = e.changedTouches[0].clientY - t.y
              if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) shift(dx < 0 ? 1 : -1)
            }}>
            <button type="button" className="icon-btn" onClick={() => shift(-1)} disabled={+week <= +monday(today)} aria-label="Semaine précédente"><IconBack size={18} /></button>
            {days.map((d, i) => (
              <button type="button" key={i} disabled={d < today}
                className={`week-day${same(value, d) ? ' on' : ''}${+d === +today ? ' today' : ''}`} onClick={() => pick(d)}>
                <small>{DOW[i]}</small><b>{d.getDate()}</b>
              </button>
            ))}
            <button type="button" className="icon-btn dp-next" onClick={() => shift(1)} aria-label="Semaine suivante"><IconBack size={18} /></button>
          </div>}
    </div>
  )
}
