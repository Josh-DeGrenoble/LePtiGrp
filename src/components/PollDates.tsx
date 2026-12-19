import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Poll, Profile } from '../lib/supabase'
import { optionDate } from '../lib/polls'
import { useSwipeX } from '../lib/swipeX'
import { Sheet } from './Sheet'
import { Avatar } from './Avatar'
import { IconBack, IconCheck } from './Icons'

const DOW = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const stop = (e: React.SyntheticEvent) => e.stopPropagation()
const at = (k: string) => new Date(`${k}T12:00:00`)
/** Teinte d'une case : 0 vote = gris, le max = couleur d'appli presque pleine */
const heat = (n: number, max: number) => (n ? Math.round(16 + 74 * (n / Math.max(1, max))) : 0)

type Props = {
  poll: Poll
  count: (i: number) => number
  mine: number[]
  disabled?: boolean
  onVote: (i: number) => void
  /** qui a voté pour la réponse i (ids) */
  who: (i: number) => string[]
  people: Profile[]
  me: string
}

/** Sondage de dates en calendrier : seulement les semaines qui ont une date proposée, plus foncé = plus de votes */
export function PollDates({ poll, count, mine, disabled, onVote, who, people, me }: Props) {
  const [open, setOpen] = useState<number | null>(null)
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
                    style={{ '--h': `${h}%` } as React.CSSProperties} aria-pressed={mine.includes(i)}
                    aria-label={`${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}, ${n} vote${n > 1 ? 's' : ''}`}
                    onClick={() => setOpen(i)}>
                    {d.getDate()}<small>{n || ''}</small>
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
      {max > 0 && <div className="pd-legend"><span>0</span>{[1, 2, 3, 4].map((k) => <i key={k} style={{ '--h': `${heat(k, 4)}%` } as React.CSSProperties} />)}<span>{max} vote{max > 1 ? 's' : ''}</span></div>}
      {/* portail : dans le chat, la bulle (glisser, appui long) ne doit ni déplacer le menu ni recevoir ses gestes */}
      {open !== null && createPortal(<div className="pd-portal" onClick={stop} onTouchStart={stop} onTouchMove={stop} onTouchEnd={stop} onPointerDown={stop} onContextMenu={stop}>
        <DateSheet open={open} setOpen={setOpen} poll={poll} count={count} mine={mine} disabled={disabled} onVote={onVote} who={who} people={people} me={me} max={max} />
      </div>, document.body)}
    </div>
  )
}

/** Menu du bas d'une date : qui a voté (pastilles), qui pas encore, bouton pour voter ; flèches / glisser = date voisine */
function DateSheet({ open, setOpen, poll, count, mine, disabled, onVote, who, people, me, max }: Props & { open: number | null; setOpen: (i: number | null) => void; max: number }) {
  // réponses dans l'ordre des jours
  const order = poll.options.map((_, i) => ({ i, d: optionDate(poll, i) })).filter((x): x is { i: number; d: string } => !!x.d)
    .sort((a, b) => a.d.localeCompare(b.d))
  const pos = order.findIndex((x) => x.i === open)
  const go = (n: number) => { const x = order[pos + n]; if (x) setOpen(x.i) }
  const swipe = useSwipeX(() => go(-1), () => go(1), { canPrev: pos > 0, canNext: pos < order.length - 1 })
  // frise des dates : la date ouverte reste visible
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => { strip.current?.querySelector('.sel')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }) }, [open])
  if (open === null || pos < 0) return <Sheet open={false} onClose={() => setOpen(null)}>{null}</Sheet>
  const day = at(order[pos].d)
  const ids = who(open)
  const named = (id: string) => people.find((p) => p.id === id)
  const voted = ids.map((id) => ({ id, p: named(id) }))
  const waiting = people.filter((p) => !ids.includes(p.id))
  const total = new Set([...people.map((p) => p.id), ...ids]).size
  const n = count(open), on = mine.includes(open)
  const Chip = ({ id, p, off }: { id: string; p?: Profile; off?: boolean }) => (
    <span className={`pd-chip${off ? ' off' : ''}`}><Avatar name={p?.display_name ?? '?'} url={p?.avatar_url} size={24} />{id === me ? 'Moi' : p?.display_name ?? 'Ancien membre'}</span>)
  return (
    <Sheet open onClose={() => setOpen(null)}>
      <div className="pd-sheet" {...swipe}>
        <div className="pd-nav">
          <button className="icon-btn" disabled={pos === 0} onClick={() => go(-1)} aria-label="Date précédente"><IconBack size={22} /></button>
          <div>
            <div className="sheet-title pd-title">{day.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
            <div className="muted small">{n} sur {total}{n && n === max ? ' · ★ la plus votée' : ''}</div>
          </div>
          <button className="icon-btn dp-next" disabled={pos === order.length - 1} onClick={() => go(1)} aria-label="Date suivante"><IconBack size={22} /></button>
        </div>
        {/* défiler la frise ne doit pas changer de date (glisser du menu) */}
        <div className="pd-strip" ref={strip} data-no-swipe onTouchStart={stop} onTouchEnd={stop}>
          {order.map(({ i, d }) => {
            const x = at(d), c = count(i), h = heat(c, max)
            return <button key={i} className={`pd-day${h > 50 ? ' strong' : ''}${mine.includes(i) ? ' mine' : ''}${i === open ? ' sel' : ''}`}
              style={{ '--h': `${h}%` } as React.CSSProperties} onClick={() => setOpen(i)}
              aria-label={x.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}>
              <small>{x.toLocaleDateString('fr-FR', { weekday: 'short' }).slice(0, 3)}</small>{x.getDate()}<small>{x.toLocaleDateString('fr-FR', { month: 'short' }).replace('.', '')}</small>
            </button>
          })}
        </div>
        <div className="pd-gauge"><i style={{ width: `${total ? (n / total) * 100 : 0}%` }} /></div>
        {voted.length > 0 && <><div className="sheet-section">✓ Ça leur va</div>
          <div className="pd-chips">{voted.map(({ id, p }) => <Chip key={id} id={id} p={p} />)}</div></>}
        {waiting.length > 0 && <><div className="sheet-section">… Pas encore voté</div>
          <div className="pd-chips">{waiting.map((p) => <Chip key={p.id} id={p.id} p={p} off />)}</div></>}
      </div>
      {disabled ? <p className="muted small pd-closed">🔒 Sondage clôturé</p>
        : <div className="sheet-action">
          <button className={`btn wide${on ? ' pd-voted' : ' primary'}`} onClick={() => onVote(open)}>
            <IconCheck size={18} /> {on ? 'J\'ai voté · retirer mon vote' : n ? 'Ça me va aussi' : 'Ça me va'}</button>
        </div>}
    </Sheet>
  )
}
