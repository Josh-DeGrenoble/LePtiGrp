// Qui vient / ne vient pas à un événement : lignes ✓ ✗ ?, barre des heures (« chacun ses heures »),
// feuille pour répondre avec ses heures. Sert sur la page de l'événement et sur sa carte dans le chat.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase, liveChannel, type EventReply, type Message } from '../lib/supabase'
import { dbWrite } from '../lib/offlineDb'
import { Sheet, SheetAction } from './Sheet'
import { Avatar } from './Avatar'
import { IconBack } from './Icons'
import { useSwipeX } from '../lib/swipeX'

/** Message « 📅 … » de création d'un événement (pas celui de sa suppression) */
export const isEventCreation = (m: Message) => m.kind === 'activity' && m.tool === 'event' && !!m.tool_new && !!m.tool_id && !(m.content ?? '').startsWith('🗑')

type ChatEvent = { id: string; flex?: boolean }
/** Événements créés dans cette conv (message de création chargé) et leurs réponses, en temps réel */
export function useChatEvents(convId: string, messages: Message[]) {
  const ids = useMemo(() => [...new Set(messages.filter(isEventCreation).map((m) => m.tool_id!))].sort(), [messages])
  const key = ids.join(',')
  const [replies, setReplies] = useState<EventReply[]>([])
  const [events, setEvents] = useState<ChatEvent[]>([])
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!ids.length) { setReplies([]); setEvents([]); return }
    // select('*') : marche aussi avant event-notes.sql (pas de colonne flex / from_time)
    const load = () => {
      supabase.from('event_replies').select('*').in('event_id', ids).then(({ data }) => { if (data) setReplies(data as EventReply[]) })
      supabase.from('events').select('*').in('id', ids).then(({ data }) => { if (data) setEvents(data as ChatEvent[]) })
    }
    load()
    // le filtre « in » du temps réel est limité à 100 valeurs : les plus récents
    const inIds = `in.(${ids.slice(-100).join(',')})`
    const ch = liveChannel(`chat-events-${convId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_replies', filter: `event_id=${inIds}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=${inIds}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [convId, key, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  return { replies, flexOf: (id: string) => !!events.find((e) => e.id === id)?.flex, reload: () => setTick((n) => n + 1) }
}

// ---------- Heures ----------
const DAY = 24 * 60
/** « 19:30:00 » → 1170 (minutes) */
export const toMin = (t: string | null | undefined) => { if (!t) return null; const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0) }
/** 1170 → « 19h30 », 1140 → « 19h », 1440 → « minuit » */
export const hm = (m: number) => m >= DAY ? 'minuit' : `${Math.floor(m / 60)}h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`
/** « 19h–23h », « dès 19h » */
export const spanLabel = (from: number | null | undefined, to: number | null | undefined) => from == null ? '' : to == null ? `dès ${hm(from)}` : `${hm(from)}–${hm(to)}`

export type Person = { id: string; name: string; avatar?: string | null; from?: number | null; to?: number | null }
export type Dispo = { yes: Person[]; no: Person[]; wait: Person[] }

/** Personnes rangées par réponse (moi en premier, puis par heure d'arrivée) */
export function dispoOf(eventId: string, replies: EventReply[], people: Person[], me: string): Dispo {
  const r = new Map(replies.filter((x) => x.event_id === eventId).map((x) => [x.user_id, x]))
  const all = people.map((p) => ({ ...p, name: p.id === me ? 'Moi' : p.name, from: toMin(r.get(p.id)?.from_time), to: toMin(r.get(p.id)?.to_time) }))
    .sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : (a.from ?? 0) - (b.from ?? 0) || a.name.localeCompare(b.name)))
  return { yes: all.filter((p) => r.get(p.id)?.going === true), no: all.filter((p) => r.get(p.id)?.going === false), wait: all.filter((p) => !r.has(p.id)) }
}

/** ✓ / ✗ / ? sur trois lignes ; les heures de chacun si l'événement est « chacun ses heures » */
export function DispoLines({ d, flex }: { d: Dispo; flex?: boolean }) {
  return <div className="dispo-lines">
    <div className="dispo-line yes"><b>✓</b><span>{d.yes.length ? d.yes.map((p, i) => <Fragment key={p.id}>{i > 0 && ', '}<span>{p.name}{flex && p.from != null && <small> {spanLabel(p.from, p.to)}</small>}</span></Fragment>) : <i>personne pour l'instant</i>}</span></div>
    {d.no.length > 0 && <div className="dispo-line no"><b>✗</b><span>{d.no.map((p) => p.name).join(', ')}</span></div>}
    {d.wait.length > 0 && <div className="dispo-line wait"><b>?</b><span>{d.wait.map((p) => p.name).join(', ')}</span></div>}
  </div>
}

const STEP = 30
/**
 * Barre des heures : du 1er arrivé au dernier parti (minuit si pas d'heure de fin), par tranches de 30 min,
 * plus foncée quand il y a plus de monde. 👥 au-dessus du moment où il y a le plus de monde.
 */
export function DispoBar({ yes }: { yes: Person[] }) {
  const [slot, setSlot] = useState<number | null>(null)
  const spans = yes.filter((p) => p.from != null).map((p) => [p.from!, p.to ?? DAY] as const)
  if (!spans.length) return null
  const start = Math.floor(Math.min(...spans.map((s) => s[0])) / 60) * 60
  const end = Math.min(DAY, Math.ceil(Math.max(...spans.map((s) => s[1])) / 60) * 60)
  const cells = Array.from({ length: Math.max(1, (end - start) / STEP) }, (_, i) => {
    const a = start + i * STEP
    return spans.filter(([f, t]) => f < a + STEP && t > a).length  // présent pendant (une partie de) la tranche
  })
  // toucher une tranche : qui est là (même feuille que « Vu par » / réactions), ← → tranche d'avant / d'après
  const timed = yes.filter((p) => p.from != null)
  const here = (i: number) => { const a = start + i * STEP; return timed.filter((p) => p.from! < a + STEP && (p.to ?? DAY) > a) }
  const max = Math.max(...cells)
  const first = cells.indexOf(max), last = cells.lastIndexOf(max)
  // pic = 1re suite de tranches au maximum
  let peakEnd = first; while (peakEnd + 1 < cells.length && cells[peakEnd + 1] === max) peakEnd++
  const pct = (i: number) => `${(i / cells.length) * 100}%`
  const hours = Array.from({ length: (end - start) / 60 + 1 }, (_, i) => start + i * 60)
  const every = hours.length > 7 ? 2 : 1
  return <div className="dispo-bar-wrap">
    <div className="dispo-peak-mark" style={{ left: pct(first), width: `calc(${pct(peakEnd + 1)} - ${pct(first)})` }}>👥 {max}</div>
    <div className="dispo-bar">
      {cells.map((n, i) => <button type="button" key={i} style={{ '--n': n / max } as React.CSSProperties} aria-label={`${hm(start + i * STEP)} : ${n} présent${n > 1 ? 's' : ''}`}
        onClick={(e) => { e.stopPropagation(); setSlot(i) }} />)}
    </div>
    <div className="dispo-ticks">{hours.map((h, i) => <span key={h} style={{ left: pct((h - start) / STEP) }}>{i % every === 0 || i === hours.length - 1 ? hm(h) : ''}</span>)}</div>
    {/* portail : la carte du chat peut être animée (transform) ; les clics ne remontent pas jusqu'à la carte */}
    {slot != null && <SlotSheet slot={slot} setSlot={setSlot} count={cells.length} label={(i) => `${hm(start + i * STEP)} – ${hm(start + (i + 1) * STEP)}`} here={here} />}
    <div className="dispo-peak">👥 {max} {max > 1 ? 'personnes' : 'personne'} {last > peakEnd ? 'au plus fort à partir de' : 'de'} {hm(start + first * STEP)}{last > peakEnd ? '' : ` à ${hm(start + (peakEnd + 1) * STEP)}`}</div>
  </div>
}

/** « Qui est là ? » sur un créneau : ‹ › ou balayer pour le créneau d'avant / d'après */
function SlotSheet({ slot, setSlot, count, label, here }: {
  slot: number; setSlot: (n: number | null) => void; count: number; label: (i: number) => string; here: (i: number) => Person[]
}) {
  const prev = () => setSlot(Math.max(0, slot - 1)), next = () => setSlot(Math.min(count - 1, slot + 1))
  const swipe = useSwipeX(prev, next, { canPrev: slot > 0, canNext: slot < count - 1 })
  const list = here(slot)
  // portail : la carte du chat peut être animée (transform) ; les clics ne remontent pas jusqu'à la carte
  return createPortal(<div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
    <Sheet open onClose={() => setSlot(null)} title="Qui est là ?">
      <div {...swipe} className="slot-body">
        <div className="slot-nav">
          <button type="button" className="icon-btn" disabled={slot === 0} onClick={prev} aria-label="Créneau d'avant"><IconBack size={20} /></button>
          <b>{label(slot)}<small>{list.length} présent{list.length > 1 ? 's' : ''}</small></b>
          <button type="button" className="icon-btn dp-next" disabled={slot === count - 1} onClick={next} aria-label="Créneau d'après"><IconBack size={20} /></button>
        </div>
        {list.length ? <div className="sgroup-card who-list">
          {list.map((p) => <div key={p.id} className="srow">
            <Avatar name={p.name} url={p.avatar} size={32} />
            <span className="srow-text">{p.name}<small>{spanLabel(p.from, p.to)}</small></span>
          </div>)}
        </div> : <p className="muted small slot-empty">Personne sur ce créneau.</p>}
      </div>
    </Sheet>
  </div>, document.body)
}

/** Ma réponse : je viens (avec mes heures si « chacun ses heures ») / je ne viens pas / effacer */
export function saveReply(eventId: string, me: string, going: boolean | null, from: string | null = null, to: string | null = null) {
  if (going == null) return dbWrite({ table: 'event_replies', op: 'delete', match: { event_id: eventId, user_id: me } })
  return dbWrite({ table: 'event_replies', op: 'upsert', onConflict: 'event_id,user_id',
    values: { event_id: eventId, user_id: me, going, ...(from || to ? { from_time: going ? from : null, to_time: going ? to : null } : {}) } })
}

/** Feuille « Je viens » d'un événement « chacun ses heures » : de … à … (sans fin = jusqu'à minuit) */
export function HoursSheet({ open, onClose, mine, suggest, onSave, flex = true }: {
  open: boolean; onClose: () => void; mine?: EventReply; suggest?: string | null; flex?: boolean
  onSave: (going: boolean | null, from: string | null, to: string | null) => void
}) {
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  useEffect(() => { if (open) { setFrom(mine?.from_time?.slice(0, 5) ?? suggest ?? ''); setTo(mine?.to_time?.slice(0, 5) ?? '') } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const bad = !!to && !!from && to <= from
  if (!flex) return <Sheet open={open} onClose={onClose} title="Ta réponse">
    <div className="hours-other">
      <button className={`btn${mine?.going === false ? ' danger-btn' : ''}`} onClick={() => onSave(false, null, null)}>✗ Je ne viens pas</button>
      {mine && <button className="btn" onClick={() => onSave(null, null, null)}>Effacer ma réponse</button>}
    </div>
    <SheetAction onClick={() => onSave(true, null, null)}>✓ Je viens</SheetAction>
  </Sheet>
  return <Sheet open={open} onClose={onClose} title="Tes heures" form>
    <div className="hours-form">
      <label><span className="muted small">À partir de</span><input type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label><span className="muted small">Jusqu'à (facultatif)</span><input type="time" value={to} onChange={(e) => setTo(e.target.value)} /></label>
    </div>
    <p className="muted small hours-hint">{bad ? 'L\'heure de fin doit être après l\'heure de début.' : to ? `Tu es compté de ${from ? hm(toMin(from)!) : '…'} à ${hm(toMin(to)!)}.` : 'Sans heure de fin : tu es compté jusqu\'à minuit.'}</p>
    <div className="hours-other">
      <button className={`btn${mine?.going === false ? ' danger-btn' : ''}`} onClick={() => onSave(false, null, null)}>✗ Je ne viens pas</button>
      {mine && <button className="btn" onClick={() => onSave(null, null, null)}>Effacer ma réponse</button>}
    </div>
    <SheetAction disabled={!from || bad} onClick={() => onSave(true, from, to || null)}>✓ Je viens{from && !bad ? ` ${spanLabel(toMin(from), toMin(to || null))}` : ''}</SheetAction>
  </Sheet>
}
