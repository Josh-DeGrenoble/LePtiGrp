// Qui vient / ne vient pas à un événement : lignes ✓ ✗ ?, barre des heures (« chacun ses heures »),
// feuille pour répondre avec ses heures. Sert sur la page de l'événement et sur sa carte dans le chat.
import { Fragment, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { supabase, liveChannel, type CalEvent, type EventReply, type Message, type Profile } from '../lib/supabase'
import { dbWrite } from '../lib/offlineDb'
import { Sheet, SheetAction } from './Sheet'
import { Avatar } from './Avatar'
import { IconBack } from './Icons'
import { useSwipeX } from '../lib/swipeX'
import { dispoRange, dispoSlots, dispoTicks, hasHours, hm, isHere, spanLabel, toMin } from '../lib/dispo'

/** Message « 📅 … » de création d'un événement (pas celui de sa suppression) */
export const isEventCreation = (m: Message) => m.kind === 'activity' && m.tool === 'event' && !!m.tool_new && !!m.tool_id && !(m.content ?? '').startsWith('🗑')

type ChatEvent = Pick<CalEvent, 'id' | 'conversation_id' | 'participants' | 'title' | 'day' | 'end_day' | 'at_time' | 'place' | 'repeat' | 'repeat_until'> & { flex?: boolean }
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
  // événement partagé « avec des amis », affiché dans la conv à deux avec chacun : ses invités ne sont pas tous dans la conv
  const guestKey = [...new Set(events.filter((e) => !e.conversation_id).flatMap((e) => e.participants))].sort().join()
  const [guests, setGuests] = useState<Profile[]>([])
  useEffect(() => {
    if (!guestKey) return setGuests([])
    supabase.from('profiles').select('*').in('id', guestKey.split(',')).then(({ data }) => { if (data) setGuests(data as Profile[]) })
  }, [guestKey])
  const eventOf = (id: string) => events.find((e) => e.id === id)
  /** Invités d'un événement sans conv ; null = les membres de la conv */
  const guestsOf = (id: string) => {
    const e = eventOf(id)
    return e && !e.conversation_id ? guests.filter((p) => e.participants.includes(p.id)) : null
  }
  return { replies, eventOf, guestsOf, flexOf: (id: string) => !!eventOf(id)?.flex, reload: () => setTick((n) => n + 1) }
}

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
    <div className="dispo-line yes"><b>✓</b><span>{d.yes.length ? d.yes.map((p, i) => <Fragment key={p.id}>{i > 0 && ', '}<span>{p.name}{flex && hasHours(p) && <small> {spanLabel(p.from, p.to)}</small>}</span></Fragment>) : <i>personne pour l'instant</i>}</span></div>
    {d.no.length > 0 && <div className="dispo-line no"><b>✗</b><span>{d.no.map((p) => p.name).join(', ')}</span></div>}
    {d.wait.length > 0 && <div className="dispo-line wait"><b>?</b><span>{d.wait.map((p) => p.name).join(', ')}</span></div>}
  </div>
}

/**
 * Barre des heures (échelle : dispoRange), par tranches de 30 min,
 * plus foncée quand il y a plus de monde. 👥 au-dessus du moment où il y a le plus de monde.
 * Quelqu'un sans heure de début / de fin : la barre s'efface en fondu de ce côté (ça peut continuer).
 */
export function DispoBar({ yes }: { yes: Person[] }) {
  const [slot, setSlot] = useState<number | null>(null)
  const range = dispoRange(yes)
  if (!range) return null
  const { start, end, openStart, openEnd } = range
  const slots = dispoSlots(range)
  // toucher une tranche : qui est là (même feuille que « Vu par » / réactions), ← → tranche d'avant / d'après
  const here = (i: number) => yes.filter((p) => isHere(p, ...slots[i]))
  const cells = slots.map((_, i) => here(i).length)
  const max = Math.max(...cells)
  const first = cells.indexOf(max)
  // pic = 1re suite de tranches au maximum
  let peakEnd = first; while (peakEnd + 1 < cells.length && cells[peakEnd + 1] === max) peakEnd++
  const pct = (m: number) => `${((m - start) / (end - start)) * 100}%`
  return <div className="dispo-bar-wrap">
    <div className="dispo-peak-mark" style={{ left: pct(slots[first][0]), width: `calc(${pct(slots[peakEnd][1])} - ${pct(slots[first][0])})` }}>👥 {max}</div>
    <div className={`dispo-bar${openStart ? ' open-start' : ''}${openEnd ? ' open-end' : ''}`}>
      {cells.map((n, i) => <button type="button" key={slots[i][0]} style={{ '--n': n / max, flexGrow: slots[i][1] - slots[i][0] } as React.CSSProperties} aria-label={`${hm(slots[i][0])} : ${n} présent${n > 1 ? 's' : ''}`}
        onClick={(e) => { e.stopPropagation(); setSlot(i) }} />)}
    </div>
    <div className="dispo-ticks">{dispoTicks(range).map((h) => <span key={h} style={{ left: pct(h) }}>{hm(h)}</span>)}</div>
    {/* portail : la carte du chat peut être animée (transform) ; les clics ne remontent pas jusqu'à la carte */}
    {slot != null && slot < slots.length && <SlotSheet slot={slot} setSlot={setSlot} count={cells.length} label={(i) => `${hm(slots[i][0])} – ${hm(slots[i][1])}`} here={here} />}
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

/** Feuille « Je viens » d'un événement « chacun ses heures » : de … à … (une seule des deux heures suffit) */
export function HoursSheet({ open, onClose, mine, suggest, onSave, flex = true }: {
  open: boolean; onClose: () => void; mine?: EventReply; suggest?: string | null; flex?: boolean
  onSave: (going: boolean | null, from: string | null, to: string | null) => void
}) {
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  useEffect(() => { if (open) { setFrom(mine?.from_time?.slice(0, 5) ?? suggest ?? ''); setTo(mine?.to_time?.slice(0, 5) ?? '') } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const bad = !!to && to <= (from || '00:00')
  const hours = spanLabel(toMin(from || null), toMin(to || null))
  if (!flex) return <Sheet open={open} onClose={onClose} title="Ta réponse">
    <div className="hours-other">
      <button className={`btn${mine?.going === false ? ' danger-btn' : ''}`} onClick={() => onSave(false, null, null)}>✗ Je ne viens pas</button>
      {mine && <button className="btn" onClick={() => onSave(null, null, null)}>Effacer ma réponse</button>}
    </div>
    <SheetAction onClick={() => onSave(true, null, null)}>✓ Je viens</SheetAction>
  </Sheet>
  return <Sheet open={open} onClose={onClose} title="Tes heures" form>
    <div className="hours-form">
      <label><span className="muted small">À partir de (facultatif)</span><input type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
      <label><span className="muted small">Jusqu'à (facultatif)</span><input type="time" value={to} onChange={(e) => setTo(e.target.value)} /></label>
    </div>
    <p className="muted small hours-hint">{bad ? 'L\'heure de fin doit être après l\'heure de début.' : from && to ? `Tu es compté de ${hm(toMin(from)!)} à ${hm(toMin(to)!)}.` : from ? 'Sans heure de fin : tu es compté jusqu\'au bout.' : to ? 'Sans heure de début : tu es compté depuis le début.' : 'Indique au moins une des deux heures.'}</p>
    <div className="hours-other">
      <button className={`btn${mine?.going === false ? ' danger-btn' : ''}`} onClick={() => onSave(false, null, null)}>✗ Je ne viens pas</button>
      {mine && <button className="btn" onClick={() => onSave(null, null, null)}>Effacer ma réponse</button>}
    </div>
    <SheetAction disabled={(!from && !to) || bad} onClick={() => onSave(true, from || null, to || null)}>✓ Je viens{hours && !bad ? ` ${hours}` : ''}</SheetAction>
  </Sheet>
}
