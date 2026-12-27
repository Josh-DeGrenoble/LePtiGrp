import { useState } from 'react'
import { errMsg } from '../lib/supabase'
import { Avatar } from './Avatar'
import { ask, notify } from './Dialog'
import { FriendPicker } from './FriendPicker'
import { Sheet } from './Sheet'

/**
 * Participants d'un outil non lié à une conv (comptes, pense-bête) : ajouter des amis, retirer quelqu'un, quitter.
 * `save` appelle le serveur, qui revérifie tout et renvoie la nouvelle liste.
 */
export function PeopleSheet({ participants, people, me, hint, status, locked, leaveAsk, leftText, save, onClose, onSaved, onLeft }: {
  participants: string[]; people: { id: string; display_name: string; avatar_url: string | null }[]; me: string
  hint: string; leaveAsk: string; leftText: string
  /** petite ligne sous le nom */
  status?: (uid: string) => string | null
  /** pourquoi cette personne ne peut pas partir (null = elle peut) */
  locked?: (uid: string) => string | null
  save: (add: string[], remove: string[]) => PromiseLike<{ data: unknown; error: unknown }>
  onClose: () => void; onSaved: (participants: string[]) => void; onLeft: () => void
}) {
  const [removed, setRemoved] = useState<string[]>([])
  const [added, setAdded] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const current = participants
    .map((uid) => people.find((p) => p.id === uid) ?? { id: uid, display_name: '?', avatar_url: null })
    .sort((a, b) => Number(b.id === me) - Number(a.id === me))
  const changed = removed.length + added.length > 0
  const left = participants.length - removed.length + added.length

  const submit = async () => {
    if (!changed || busy) return
    setBusy(true)
    const { data, error } = await save(added, removed)
    setBusy(false)
    if (error) return notify(errMsg(error))
    onSaved((data as string[] | null) ?? participants.filter((p) => !removed.includes(p)).concat(added))
    onClose()
    notify([added.length && `${added.length} ajouté${added.length > 1 ? 's' : ''}`, removed.length && `${removed.length} retiré${removed.length > 1 ? 's' : ''}`].filter(Boolean).join(' · '))
  }

  const leave = async () => {
    if (busy || !(await ask(leaveAsk))) return
    setBusy(true)
    const { error } = await save([], [me])
    setBusy(false)
    if (error) return notify(errMsg(error))
    onClose(); onLeft(); notify(leftText)
  }

  return (
    <Sheet open onClose={onClose} title="Participants" form tall>
      <div className="list-card">
        {current.map((p) => {
          const out = removed.includes(p.id)
          const lock = locked?.(p.id) ?? null
          const info = out ? 'Sera retiré' : status?.(p.id)
          return (
            <div key={p.id} className={`settings-row ledger-member${out ? ' out' : ''}`}>
              <Avatar name={p.display_name} url={p.avatar_url} size={32} />
              <span className="ledger-member-name"><b>{p.id === me ? 'Moi' : p.display_name}</b>
                {info && <small className="muted">{info}</small>}</span>
              {out
                ? <button className="link-btn" onClick={() => setRemoved((r) => r.filter((x) => x !== p.id))}>Annuler</button>
                : lock ? <small className="muted ledger-member-lock">{lock}</small>
                  : p.id === me ? <button className="link-btn danger" onClick={leave} disabled={busy}>Quitter</button>
                    : <button className="link-btn danger" onClick={() => setRemoved((r) => [...r, p.id])}>Retirer</button>}
            </div>
          )
        })}
      </div>
      <p className="muted small share-hint">{hint}</p>
      <div className="sheet-section">Ajouter des amis</div>
      <FriendPicker selected={added} onChange={setAdded} exclude={participants} />
      <button className="btn primary wide share-tool-go" disabled={!changed || busy || left < 1} onClick={submit}>
        {busy ? 'Enregistrement…' : changed ? 'Enregistrer' : 'Aucun changement'}
      </button>
    </Sheet>
  )
}
