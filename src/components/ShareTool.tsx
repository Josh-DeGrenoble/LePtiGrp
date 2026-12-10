import { useState } from 'react'
import { supabase, errMsg, type Shared } from '../lib/supabase'
import { cachedTools, type Share, type ToolKind } from '../lib/tools'
import { useOnline, writeCache } from '../lib/network'
import { ShareChooser } from './ShareChooser'
import { Sheet } from './Sheet'
import { IconUserPlus } from './Icons'
import { notify } from './Dialog'

export type SharePatch = { participants: string[]; conversation_id: string | null }

/**
 * « Partager » : seulement quand je suis SEUL sur l'outil (Moi seul).
 * Même choix qu'à la création : une conv (set_tool_conv) ou des amis (share_tool).
 * Une fois partagé, le bouton disparaît.
 */
export function ShareTool({ kind, item, me, title, onShared }: {
  kind: Exclude<ToolKind, 'santa'>; item: Shared | null; me: string; title?: string; onShared: (patch: SharePatch) => void
}) {
  const [open, setOpen] = useState(false)
  const [share, setShare] = useState<Share>({ mode: 'conv', conv: null, ids: [] })
  const [busy, setBusy] = useState(false)
  const online = useOnline()
  if (!item || item.conversation_id || item.participants.some((p) => p !== me)) return null

  const ok = share.mode === 'conv' ? !!share.conv : share.ids.length > 0
  const close = () => { setOpen(false); setShare({ mode: 'conv', conv: null, ids: [] }) }

  const save = async () => {
    if (!ok || busy) return
    setBusy(true)
    try {
      let patch: SharePatch
      if (share.mode === 'conv') {
        const { error } = await supabase.rpc('set_tool_conv', { kind, tool: item.id, conv: share.conv })
        if (error) throw error
        patch = { participants: item.participants, conversation_id: share.conv }
        // un sondage de conv apparaît aussi dans le chat, comme un message votable (comme à la création)
        if (kind === 'polls') {
          const { error: e } = await supabase.from('messages').insert({ conversation_id: share.conv, content: `📊 Sondage : ${title ?? ''}`.trim(), poll_id: item.id })
          if (e) throw e
        }
      } else {
        const { data, error } = await supabase.rpc('share_tool', { kind, tool: item.id, add: share.ids })
        if (error) throw error
        patch = { participants: (data as string[] | null) ?? [...item.participants, ...share.ids], conversation_id: null }
      }
      writeCache(`tools:${kind}`, cachedTools(kind).map((t) => t.id === item.id ? { ...t, ...patch } : t))
      onShared(patch)
      close()
      notify(share.mode === 'conv' ? 'Partagé avec la conv' : share.ids.length > 1 ? `Partagé avec ${share.ids.length} amis` : 'Partagé')
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }

  return <>
    <button className="settings-row share-tool" onClick={() => online ? setOpen(true) : notify('Pas de réseau : il faut être connecté pour partager.')}>
      <IconUserPlus size={20} />
      <span><b>Partager</b><small className="muted">Toi seul pour l’instant</small></span>
    </button>
    <Sheet open={open} onClose={close} title="Partager avec" tall>
      <ShareChooser value={share} onChange={setShare} noSolo />
      <button className="btn primary wide share-tool-go" disabled={!ok || busy} onClick={save}>
        {busy ? 'Partage…' : share.mode === 'conv' ? (share.conv ? 'Partager avec la conv' : 'Choisis une conv')
          : share.ids.length ? `Partager avec ${share.ids.length} ami${share.ids.length > 1 ? 's' : ''}` : 'Choisis des amis'}
      </button>
    </Sheet>
  </>
}
