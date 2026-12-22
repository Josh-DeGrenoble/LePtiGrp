import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Avatar } from './Avatar'
import { notify } from './Dialog'
import { MyIbanSwitch, type useLedgerIbans } from './LedgerIbans'
import { Sheet, SheetAction } from './Sheet'
import { supabase, errMsg, type Ledger, type Profile } from '../lib/supabase'
import type { DebtRef } from '../lib/crypto/core'
import { debtLine, debtText, type Debt } from '../lib/debts'
import { cachedFriends, loadFriends } from '../lib/friends'
import { cachedConversations } from '../lib/myConversations'
import { queueMessage } from '../lib/network'
import { euro } from '../lib/tools'
import { spaceBlock } from '../lib/usage'

/** Envoyer l'état des comptes : dans la conv liée, ou en privé à chaque ami qui doit de l'argent (il ne voit que ses dettes) */
export function SendDebts({ ledger, transfers, people, everyone, me, ibans, onClose }: {
  ledger: Ledger; transfers: { from: string; to: string; cents: number }[]; people: Profile[]; everyone: Profile[]; me: string
  ibans: ReturnType<typeof useLedgerIbans>; onClose: () => void
}) {
  const nav = useNavigate()
  const [convs] = useState(cachedConversations)
  const [friends, setFriends] = useState<string[]>(() => cachedFriends().friends.map((f) => f.id))
  useEffect(() => { loadFriends().then((r) => setFriends(r.friends.map((f) => f.id))).catch(() => { /* cache */ }) }, [])
  const linked = ledger.conversation_id
  const conv = convs.find((c) => c.id === linked)
  const name = (uid: string) => everyone.find((p) => p.id === uid)?.display_name ?? '?'
  const debts: Debt[] = transfers.map((t) => ({ f: t.from, fn: name(t.from), to: t.to, tn: name(t.to), c: t.cents }))
  // en privé : ceux qui doivent de l'argent, sauf moi ; inutile si la conv liée est déjà une conversation à deux
  const debtors = conv && !conv.is_group ? [] : [...new Set(debts.map((d) => d.f))].filter((uid) => uid !== me)
  const [mode, setMode] = useState<'conv' | 'dm'>(linked ? 'conv' : 'dm')
  const [off, setOff] = useState<string[]>([])
  const chosen = debtors.filter((uid) => friends.includes(uid) && !off.includes(uid))
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  const send = async () => {
    if (lock.current) return
    lock.current = true; setBusy(true)
    const sent: string[] = [], failed: string[] = []
    const post = (to: string, ref: DebtRef, reader: string | null) => {
      queueMessage({ conversation_id: to, author_id: me, content: debtText(ref, reader), mentions: [], mention_all: false, debts: ref })
      sent.push(to)
    }
    try {
      const full = await spaceBlock(false)
      if (full) return notify(full)
      if (mode === 'conv') post(linked!, { l: ledger.id, n: ledger.name, t: debts }, null)
      else for (const uid of chosen) {
        const { data, error } = await supabase.rpc('get_or_create_dm', { friend: uid })
        if (error) { failed.push(`${name(uid)} : ${errMsg(error)}`); continue }
        post(data as string, { l: ledger.id, n: ledger.name, t: debts.filter((d) => d.f === uid) }, uid)
      }
    } finally { lock.current = false; setBusy(false) }
    if (!sent.length) return notify(`Pas envoyé à ${failed.join(', ')}`)
    onClose()
    if (failed.length) notify(`Pas envoyé à ${failed.join(', ')}`)
    else if (sent.length > 1) notify(`Envoyé à ${sent.length} amis`)
    else nav(`/c/${sent[0]}`, { state: { from: `/accounts/${ledger.id}` } })
  }

  const iAmOwed = debts.some((d) => d.to === me)
  return (
    <Sheet open onClose={() => !busy && onClose()} title="Envoyer l'état des comptes" tall>
      {linked && debtors.length > 0 && <div className="segmented share-modes">
        <button className={mode === 'conv' ? 'on' : ''} onClick={() => setMode('conv')}>Dans le groupe</button>
        <button className={mode === 'dm' ? 'on' : ''} onClick={() => setMode('dm')}>En privé</button>
      </div>}
      {mode === 'conv' ? <>
        <p className="muted small share-hint">Tout le monde verra ce récap{conv?.name ? ` dans « ${conv.name} »` : ''} :</p>
        <div className="debt-preview">{debts.map((d) => <span key={`${d.f}-${d.to}`}>{debtLine(d, me)}</span>)}</div>
      </> : <>
        <p className="muted small share-hint">Chacun reçoit seulement ce qu'il doit, en message privé.</p>
        <div className="list">{debtors.map((uid) => {
          const p = everyone.find((x) => x.id === uid)
          const friend = friends.includes(uid), on = chosen.includes(uid)
          const owes = debts.filter((d) => d.f === uid)
          return <button key={uid} className={`tag-friend picker-friend${on ? ' on' : ''}`} disabled={!friend || busy} aria-pressed={on}
            onClick={() => setOff((o) => o.includes(uid) ? o.filter((x) => x !== uid) : [...o, uid])}>
            <Avatar name={name(uid)} url={p?.avatar_url ?? null} size={36} />
            <span className="debt-who">{name(uid)}<small className="muted">{friend
              ? owes.map((d) => `${euro(d.c / 100)} à ${d.to === me ? 'toi' : d.tn}`).join(', ')
              : 'Pas dans tes amis'}</small></span>
            <span className="tag-dot" />
          </button>
        })}</div>
      </>}
      {iAmOwed && <MyIbanSwitch ledgerId={ledger.id} people={people} me={me} ibans={ibans} ro={busy} />}
      <p className="muted small share-hint">Ceux qui doivent de l'argent pourront copier l'IBAN, s'il est partagé dans ces comptes.</p>
      <SheetAction onClick={send} disabled={busy || (mode === 'dm' && !chosen.length)}>
        {busy ? 'Envoi…' : mode === 'conv' ? 'Envoyer dans la conversation' : !chosen.length ? 'Choisis au moins un ami' : chosen.length === 1 ? `Envoyer à ${name(chosen[0])}` : `Envoyer à ${chosen.length} amis`}
      </SheetAction>
    </Sheet>
  )
}
