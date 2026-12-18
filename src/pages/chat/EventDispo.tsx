// Morceau du chat (src/pages/Chat.tsx) : qui vient / ne vient pas, sur le message de création d'un événement
import { useEffect, useMemo, useState } from 'react'
import { supabase, liveChannel, type EventReply, type Member, type Message } from '../../lib/supabase'
import { Avatar } from '../../components/Avatar'

/** Message « 📅 … » de création d'un événement (pas celui de sa suppression) */
export const isEventCreation = (m: Message) => m.kind === 'activity' && m.tool === 'event' && !!m.tool_new && !!m.tool_id && !(m.content ?? '').startsWith('🗑')

/** Réponses aux événements créés dans cette conv (ceux dont le message de création est chargé), en temps réel */
export function useEventReplies(convId: string, messages: Message[]) {
  const ids = useMemo(() => [...new Set(messages.filter(isEventCreation).map((m) => m.tool_id!))].sort(), [messages])
  const key = ids.join(',')
  const [replies, setReplies] = useState<EventReply[]>([])
  useEffect(() => {
    if (!ids.length) { setReplies([]); return }
    const load = () => supabase.from('event_replies').select('event_id, user_id, going').in('event_id', ids)
      .then(({ data }) => { if (data) setReplies(data as EventReply[]) })
    load()
    // le filtre « in » du temps réel est limité à 100 valeurs : les plus récents
    const ch = liveChannel(`chat-event-replies-${convId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_replies', filter: `event_id=in.(${ids.slice(-100).join(',')})` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [convId, key]) // eslint-disable-line react-hooks/exhaustive-deps
  return replies
}

type Person = { id: string; name: string; avatar: string | null | undefined }
export type Dispo = { yes: Person[]; no: Person[]; wait: Person[] }

/** Membres de la conv rangés par réponse (moi en premier) */
export function dispoOf(eventId: string, replies: EventReply[], members: Member[], me: string): Dispo {
  const people = members.map((m) => ({ id: m.user_id, name: m.user_id === me ? 'Moi' : m.profiles?.display_name ?? '?', avatar: m.profiles?.avatar_url }))
    .sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : a.name.localeCompare(b.name)))
  const r = new Map(replies.filter((x) => x.event_id === eventId).map((x) => [x.user_id, x.going]))
  return { yes: people.filter((p) => r.get(p.id) === true), no: people.filter((p) => r.get(p.id) === false), wait: people.filter((p) => !r.has(p.id)) }
}

const MAX = 6  // avatars montrés par ligne, ensuite « +N »
function Faces({ list, no }: { list: Person[]; no?: boolean }) {
  return <span className={`dispo-faces${no ? ' no' : ''}`}>
    {list.slice(0, list.length > MAX ? MAX - 1 : MAX).map((p) => <Avatar key={p.id} name={p.name} url={p.avatar} size={22} />)}
    {list.length > MAX && <span className="dispo-more">+{list.length - MAX + 1}</span>}
  </span>
}

/** Une ligne : ✓ avatars N   ✗ avatars N   ? N — toucher = la liste des noms */
export function DispoRow({ d, onOpen }: { d: Dispo; onOpen: () => void }) {
  return (
    <button type="button" className="dispo-row" onClick={(e) => { e.stopPropagation(); onOpen() }} aria-label="Voir qui vient">
      {d.yes.length > 0 ? <span className="dispo-group yes"><b>✓</b><Faces list={d.yes} /><small>{d.yes.length}</small></span>
        : <span className="dispo-group yes empty"><b>✓</b><small>personne pour l'instant</small></span>}
      {d.no.length > 0 && <span className="dispo-group no"><b>✗</b><Faces list={d.no} no /><small>{d.no.length}</small></span>}
      {d.wait.length > 0 && <span className="dispo-group wait"><b>?</b><small>{d.wait.length}</small></span>}
    </button>
  )
}

/** Contenu de la feuille « Qui vient ? » */
export function DispoList({ d }: { d: Dispo }) {
  return <>{([['Viennent', d.yes, 'yes'], ['Ne viennent pas', d.no, 'no'], ['Pas encore répondu', d.wait, 'wait']] as const).map(([label, list, k]) => list.length > 0 && (
    <div key={k}>
      <div className="section-title">{label} ({list.length})</div>
      <div className="sgroup-card who-list">
        {list.map((p) => <div key={p.id} className="srow">
          <Avatar name={p.name} url={p.avatar} size={32} />
          <span className="srow-text">{p.name}</span>
          <span className={`event-me ${k}`}>{k === 'yes' ? '✓' : k === 'no' ? '✗' : '?'}</span>
        </div>)}
      </div>
    </div>
  ))}</>
}
