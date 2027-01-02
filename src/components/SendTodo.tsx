import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar } from './Avatar'
import { notify } from './Dialog'
import { Sheet, SheetAction } from './Sheet'
import { supabase, errMsg, type List, type Profile } from '../lib/supabase'
import type { TodoRef } from '../lib/crypto/core'
import { cachedFriends, loadFriends } from '../lib/friends'
import { cachedConversations } from '../lib/myConversations'
import { queueMessage } from '../lib/network'
import { todoLine, todoMore, todoText } from '../lib/todo'
import { spaceBlock } from '../lib/usage'

/** Rappeler ce qui reste à prendre : dans la conv liée, sinon en privé à ceux qui partagent le pense-bête */
export function SendTodo({ list, todo, people, me, onClose }: { list: List; todo: TodoRef; people: Profile[]; me: string; onClose: () => void }) {
  const nav = useNavigate()
  const linked = list.conversation_id
  const [conv] = useState(() => cachedConversations().find((c) => c.id === linked))
  const [friends, setFriends] = useState<string[]>(() => cachedFriends().friends.map((f) => f.id))
  useEffect(() => { loadFriends().then((r) => setFriends(r.friends.map((f) => f.id))).catch(() => { /* cache */ }) }, [])
  const others = people.filter((p) => p.id !== me)
  const [off, setOff] = useState<string[]>([])
  const chosen = others.filter((p) => friends.includes(p.id) && !off.includes(p.id))
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  const send = async () => {
    if (lock.current) return
    lock.current = true; setBusy(true)
    const sent: string[] = [], failed: string[] = []
    const post = (to: string) => {
      queueMessage({ conversation_id: to, author_id: me, content: todoText(todo), mentions: [], mention_all: false, todo })
      sent.push(to)
    }
    try {
      const full = await spaceBlock(false)
      if (full) return notify(full)
      if (linked) post(linked)
      else for (const p of chosen) {
        const { data, error } = await supabase.rpc('get_or_create_dm', { friend: p.id })
        if (error) failed.push(`${p.display_name} : ${errMsg(error)}`)
        else post(data as string)
      }
    } finally { lock.current = false; setBusy(false) }
    if (!sent.length) return notify(`Pas envoyé à ${failed.join(', ')}`)
    onClose()
    if (failed.length) notify(`Pas envoyé à ${failed.join(', ')}`)
    else if (sent.length > 1) notify(`Envoyé à ${sent.length} amis`)
    else nav(`/c/${sent[0]}`, { state: { from: `/notes/${list.id}` } })
  }

  return (
    <Sheet open onClose={() => !busy && onClose()} title="Rappeler ce qui reste à prendre" tall>
      <div className="debt-preview">
        {todo.i.map((i, k) => <span key={k}>{todoLine(i)}</span>)}
        {todo.r > 0 && <span className="muted">{todoMore(todo.r)}</span>}
      </div>
      {linked
        ? <p className="muted small share-hint">Envoyé {conv?.name ? `dans « ${conv.name} »` : 'dans la conversation'}. Le message suit la liste en direct ; le toucher ouvre le pense-bête.</p>
        : <>
          <p className="muted small share-hint">Envoyé en message privé. Le message suit la liste en direct ; le toucher ouvre le pense-bête.</p>
          <div className="list">{others.map((p) => {
            const friend = friends.includes(p.id), on = chosen.includes(p)
            return <button key={p.id} className={`tag-friend picker-friend${on ? ' on' : ''}`} disabled={!friend || busy} aria-pressed={on}
              onClick={() => setOff((o) => o.includes(p.id) ? o.filter((x) => x !== p.id) : [...o, p.id])}>
              <Avatar name={p.display_name} url={p.avatar_url} size={36} />
              <span className="debt-who">{p.display_name}{!friend && <small className="muted">Pas dans tes amis</small>}</span>
              <span className="tag-dot" />
            </button>
          })}</div>
        </>}
      <SheetAction onClick={send} disabled={busy || (!linked && !chosen.length)}>
        {busy ? 'Envoi…' : linked ? 'Envoyer dans la conversation' : !chosen.length ? 'Choisis au moins un ami' : chosen.length === 1 ? `Envoyer à ${chosen[0].display_name}` : `Envoyer à ${chosen.length} amis`}
      </SheetAction>
    </Sheet>
  )
}
