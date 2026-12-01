import { useState } from 'react'
import { supabase, errMsg, type Profile, type Shared } from '../lib/supabase'
import { cachedTools, type ToolKind } from '../lib/tools'
import { useOnline, writeCache } from '../lib/network'
import { FriendPicker } from './FriendPicker'
import { Sheet } from './Sheet'
import { IconUserPlus } from './Icons'
import { notify } from './Dialog'

/**
 * « Partager avec d'autres » : ajoute des amis aux participants d'un outil (Moi seul ou Avec des amis).
 * Rien pour un outil lié à une conv : ce sont les membres de la conv qui y ont accès.
 */
export function ShareTool({ kind, item, people, me, onShared }: {
  kind: Exclude<ToolKind, 'santa'>; item: Shared | null; people: Profile[]; me: string; onShared: (participants: string[]) => void
}) {
  const [open, setOpen] = useState(false)
  const [ids, setIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const online = useOnline()
  if (!item || item.conversation_id) return null

  const others = people.filter((p) => p.id !== me && item.participants.includes(p.id))
  const who = others.length ? `Avec ${others.map((p) => p.display_name).join(', ')}` : 'Toi seul pour l’instant'

  const save = async () => {
    if (!ids.length || busy) return
    setBusy(true)
    const { data, error } = await supabase.rpc('share_tool', { kind, tool: item.id, add: ids })
    setBusy(false)
    if (error) return notify(errMsg(error))
    const participants = (data as string[] | null) ?? [...item.participants, ...ids]
    writeCache(`tools:${kind}`, cachedTools(kind).map((t) => t.id === item.id ? { ...t, participants } : t))
    onShared(participants)
    setOpen(false); setIds([])
    notify(ids.length > 1 ? `Partagé avec ${ids.length} amis` : 'Partagé')
  }

  return <>
    <button className="settings-row share-tool" onClick={() => online ? setOpen(true) : notify('Pas de réseau : il faut être connecté pour partager.')}>
      <IconUserPlus size={20} />
      <span><b>Partager avec d'autres</b><small className="muted">{who}</small></span>
    </button>
    <Sheet open={open} onClose={() => { setOpen(false); setIds([]) }} title="Partager avec" tall>
      <FriendPicker selected={ids} onChange={setIds} exclude={item.participants} />
      <button className="btn primary wide share-tool-go" disabled={!ids.length || busy} onClick={save}>
        {busy ? 'Partage…' : ids.length ? `Partager avec ${ids.length} ami${ids.length > 1 ? 's' : ''}` : 'Choisis des amis'}
      </button>
    </Sheet>
  </>
}
