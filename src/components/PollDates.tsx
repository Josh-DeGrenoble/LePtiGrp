import type { Poll } from '../lib/supabase'
import { optionDate } from '../lib/polls'

const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const at = (k: string) => new Date(`${k}T12:00:00`)
/** Teinte d'une case : 0 vote = gris, le max = couleur d'appli presque pleine */
const heat = (n: number, max: number) => (n ? Math.round(16 + 74 * (n / Math.max(1, max))) : 0)

type Props = {
  poll: Poll
  count: (i: number) => number
  mine: number[]
  disabled?: boolean
  onVote: (i: number) => void
}

/** Sondage de dates en calendrier : seulement les semaines qui ont une date proposée, plus foncé = plus de votes */
export function PollDates({ poll, count, mine, disabled, onVote }: Props) {
  const byDay = new Map<string, number>()
  poll.options.forEach((_, i) => { const d = optionDate(poll, i); if (d && !byDay.has(d)) byDay.set(d, i) })
  const max = Math.max(0, ...poll.options.map((_, i) => count(i)))
  // lundis des semaines utiles, dans l'ordre
  const mondays = [...new Set([...byDay.keys()].map((k) => { const d = at(k); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d) }))].sort()
  let month = -1

  return (
    <div className="pd">
      <div className="dp-grid">{DOW.map((d, i) => <span key={i} className="dp-dow">{d}</span>)}</div>
      {mondays.map((m) => {
        const days = Array.from({ length: 7 }, (_, i) => { const d = at(m); d.setDate(d.getDate() + i); return d })
        // nom du mois quand il change (1er jour proposé de la semaine)
        const first = days.find((d) => byDay.has(ymd(d)))!
        const label = first.getMonth() !== month ? first.toLocaleDateString('fr-FR', { month: 'long', year: first.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined }) : null
        month = first.getMonth()
        return (
          <div key={m}>
            {label && <div className="pd-month">{label}</div>}
            <div className="dp-grid pd-week">
              {days.map((d) => {
                const i = byDay.get(ymd(d))
                if (i === undefined) return <span key={+d} className="pd-day off">{d.getDate()}</span>
                const n = count(i), h = heat(n, max)
                return (
                  <button key={+d} className={`pd-day${h > 50 ? ' strong' : ''}${mine.includes(i) ? ' mine' : ''}${n && n === max ? ' best' : ''}`}
                    style={{ '--h': `${h}%` } as React.CSSProperties} aria-disabled={disabled} aria-pressed={mine.includes(i)}
                    aria-label={`${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}, ${n} vote${n > 1 ? 's' : ''}`}
                    onClick={() => onVote(i)}>
                    {d.getDate()}<small>{n || ''}</small>
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
      {max > 0 && <div className="pd-legend"><span>0</span>{[1, 2, 3, 4].map((k) => <i key={k} style={{ '--h': `${heat(k, 4)}%` } as React.CSSProperties} />)}<span>{max} vote{max > 1 ? 's' : ''}</span></div>}
    </div>
  )
}
