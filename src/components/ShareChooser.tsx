import { useConvSizes, isCrowd } from '../lib/convSizes'
import { useEffect, useState } from 'react'
import { Avatar } from './Avatar'
import { FriendPicker } from './FriendPicker'
import type { ConvSummary } from '../lib/supabase'
import { cachedConversations, fetchConversations } from '../lib/myConversations'
import type { Share } from '../lib/tools'

const MODES: { mode: Share['mode']; label: string }[] = [{ mode: 'me', label: 'Moi seul' }, { mode: 'conv', label: 'Une conv' }, { mode: 'free', label: 'Avec des amis' }]

/** Avec qui partager un outil : moi seul, les membres d'une conv, ou des amis choisis (filtre par cercles) */
export function ShareChooser({ value, onChange, noSolo, fold }: { value: Share; onChange: (s: Share) => void; noSolo?: boolean
  /** conv choisie : la liste se replie sur elle, avec « Changer » */
  fold?: boolean }) {
  const [convs, setConvs] = useState<ConvSummary[]>(cachedConversations)
  const [all, setAll] = useState(false)
  const picked = fold && !all ? convs.find((c) => c.id === value.conv) : undefined
  const sizes = useConvSizes(convs)
  useEffect(() => {
    fetchConversations().then((d) => { if (d) setConvs(d) })
  }, [])

  return <>
    <div className="segmented share-modes">
      {MODES.filter((m) => !noSolo || m.mode !== 'me').map((m) => <button key={m.mode} className={value.mode === m.mode ? 'on' : ''} onClick={() => onChange({ ...value, mode: m.mode })}>{m.label}</button>)}
    </div>
    {value.mode === 'me' && <p className="muted small share-hint">Visible par toi seul.</p>}
    {value.mode === 'conv' && <div className="list-card fade-in">
      {(picked ? [picked] : convs).map((c) => (
        <button key={c.id} className={`settings-row conv-pick${value.conv === c.id ? ' on' : ''}`} onClick={() => { if (picked) return setAll(true); setAll(false); onChange({ ...value, conv: c.id }) }}>
          <Avatar name={c.name ?? '?'} url={c.avatar_url} size={34} group={isCrowd(sizes, c)} /><span>{c.name ?? 'Discussion'}</span>
          {picked ? <small className="link-btn">Changer</small> : <span className="radio" />}
        </button>
      ))}
    </div>}
    {value.mode === 'free' && <div className="fade-in"><FriendPicker selected={value.ids} onChange={(ids) => onChange({ ...value, ids })} /></div>}
  </>
}
