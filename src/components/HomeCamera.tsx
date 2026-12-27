import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, errMsg, type ConvSummary } from '../lib/supabase'
import { loadFriends, cachedFriends, type FriendWithTags } from '../lib/friends'
import { queueMessage } from '../lib/network'
import { spaceBlock } from '../lib/usage'
import { uploadPhoto } from '../lib/media'
import { norm } from '../lib/format'
import { notify } from './Dialog'
import { Avatar } from './Avatar'
import { useBackClose } from '../lib/backClose'
import { IconCamera, IconClose } from './Icons'
import { PhotoEditor } from './PhotoEditor'
import { Sheet, SheetAction } from './Sheet'

type Target = { key: string; name: string; avatar: string | null; group: boolean; conv?: string; friend?: string }
type Pending = { canvas: HTMLCanvasElement; caption: string; snap: boolean; done: () => void; cancel: () => void }

/**
 * Bouton appareil photo de l'accueil (à gauche du +) : prendre une photo, la retoucher avec l'éditeur du chat,
 * puis l'envoyer (chiffrée, comme dans le chat) à une ou plusieurs discussions ou amis.
 */
export function HomeCamera({ convs, me, ask, onAsked }: { convs: ConvSummary[]; me: string; ask?: boolean; onAsked?: () => void }) {
  const nav = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<Blob | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setFile(f); onAsked?.() } }
  useBackClose(!!ask, () => onAsked?.())

  // « Envoyer » dans l'éditeur ouvre le choix des destinataires ; l'éditeur reste ouvert dessous (retour = retouches gardées)
  const onSend = (canvas: HTMLCanvasElement, caption: string, snap: boolean) => new Promise<void>((res, rej) =>
    setPending({ canvas, caption, snap, done: res, cancel: () => rej(new Error('')) }))

  return <>
    <button className="fab cam-fab" onClick={() => input.current?.click()} aria-label="Prendre une photo"><IconCamera size={28} /></button>
    <input ref={input} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
    {/* venu du widget Android : le navigateur n'ouvre l'appareil photo que sur un appui dans la page, d'où ce grand bouton */}
    {ask && <div className="cam-ask" role="dialog" aria-label="Prendre une photo">
      <button className="cam-ask-go" autoFocus onClick={() => input.current?.click()}><span><IconCamera size={64} /></span>Touche pour prendre la photo</button>
      <button className="icon-btn cam-ask-close" onClick={onAsked} aria-label="Fermer"><IconClose size={24} /></button>
    </div>}
    {file && <PhotoEditor file={file} onCancel={() => { pending?.cancel(); setPending(null); setFile(null) }} onSend={onSend} />}
    {pending && <SendTo convs={convs} me={me} pending={pending}
      onClose={() => { pending.cancel(); setPending(null) }}
      onSent={(conv) => { pending.done(); setPending(null); setFile(null); if (conv) nav(`/c/${conv}`, { state: { from: '/' } }) }} />}
  </>
}

function SendTo({ convs, me, pending, onClose, onSent }: {
  convs: ConvSummary[]; me: string; pending: Pending; onClose: () => void; onSent: (onlyConv: string | null) => void
}) {
  const [friends, setFriends] = useState<FriendWithTags[]>(() => cachedFriends().friends)
  useEffect(() => { loadFriends().then((r) => setFriends(r.friends)).catch(() => { /* cache */ }) }, [])
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const [busy, setBusy] = useState<number | null>(null)

  // discussions (favoris d'abord, puis les plus récentes), puis les amis sans conversation à deux
  const targets = useMemo<Target[]>(() => {
    const dm = new Set(convs.filter((c) => !c.is_group && c.other_user_id).map((c) => c.other_user_id))
    const list: Target[] = [...convs].sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite))
      .map((c) => ({ key: c.id, name: c.name ?? '?', avatar: c.avatar_url, group: c.is_group, conv: c.id }))
    const rest = friends.filter((f) => !dm.has(f.id)).sort((a, b) => a.display_name.localeCompare(b.display_name, 'fr'))
      .map((f) => ({ key: `f:${f.id}`, name: f.display_name, avatar: f.avatar_url, group: false, friend: f.id }))
    return [...list, ...rest]
  }, [convs, friends])
  const shown = targets.filter((t) => sel.includes(t.key) || norm(t.name).includes(norm(q.trim())))
  const toggle = (k: string) => setSel((s) => s.includes(k) ? s.filter((x) => x !== k) : [...s, k])

  const send = async () => {
    if (busy !== null || !sel.length) return
    const full = await spaceBlock(true)
    if (full) return notify(full)
    if (!navigator.onLine) return notify('Il faut du réseau pour envoyer une photo.')
    const chosen = targets.filter((t) => sel.includes(t.key))
    const sent: string[] = []
    const sentKeys: string[] = []
    const failed: string[] = []
    for (const [i, t] of chosen.entries()) {
      setBusy(i)
      try {
        let conv = t.conv
        if (!conv) {
          const { data, error } = await supabase.rpc('get_or_create_dm', { friend: t.friend })
          if (error) throw error
          conv = data as string
        }
        // une copie chiffrée par discussion (clé de photo et chemin propres à chaque conv)
        const client_id = crypto.randomUUID()
        const photo = await uploadPhoto(conv, client_id, pending.canvas)
        queueMessage({ conversation_id: conv, author_id: me, content: pending.caption, mentions: [], mention_all: false, photo, client_id, ...(pending.snap ? { snap: true } : {}) })
        sent.push(conv); sentKeys.push(t.key)
      } catch (e) { failed.push(`${t.name} : ${errMsg(e)}`) }
    }
    setBusy(null)
    if (failed.length) {
      setSel((s) => s.filter((k) => !sentKeys.includes(k)))
      notify(`Pas envoyée à ${failed.join(', ')}`)
      if (!sent.length) return
    }
    onSent(sent.length === 1 && chosen.length === 1 ? sent[0] : null)
  }

  return <div className="cam-send">
    <Sheet form open onClose={() => busy === null && onClose()} title="Envoyer à…">
      <input className="search" type="search" placeholder="Rechercher une discussion ou un ami…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="list">
        {shown.map((t) => {
          const on = sel.includes(t.key)
          return <button key={t.key} className={`tag-friend picker-friend${on ? ' on' : ''}`} onClick={() => toggle(t.key)} aria-pressed={on} disabled={busy !== null}>
            <Avatar name={t.name} url={t.avatar} size={36} group={t.group} />
            <span>{t.name}{t.friend && <small className="muted"> · nouvelle discussion</small>}</span>
            <span className="tag-dot" />
          </button>
        })}
        {!shown.length && <p className="empty">Personne à qui l'envoyer.</p>}
      </div>
      <SheetAction onClick={send} disabled={busy !== null || !sel.length}>
        {busy !== null ? <><span className="spinner" aria-hidden /> Envoi{sel.length > 1 ? ` ${busy + 1} / ${sel.length}` : ''}…</>
          : !sel.length ? 'Choisis au moins un destinataire' : `Envoyer${pending.snap ? ' (👻 cachée)' : ''} à ${sel.length > 1 ? `${sel.length} destinataires` : targets.find((t) => t.key === sel[0])?.name}`}
      </SheetAction>
    </Sheet>
  </div>
}
