import { BackButton } from '../components/BackButton'
import { LimitedInput } from '../components/LimitedInput'
import { notify } from '../components/Dialog'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, errMsg } from '../lib/supabase'
import { Screen } from '../components/Layout'
import { FriendPicker } from '../components/FriendPicker'
import { Avatar } from '../components/Avatar'
import { AvatarChooser } from '../components/AvatarChooser'
import { Sheet } from '../components/Sheet'
import { AVATAR_BGS, LOGO_CATEGORIES, emojiAvatar } from '../lib/avatars'

/** Logo tiré au hasard (fond + logo), modifiable avant de créer le groupe */
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]
const randomLogo = () => emojiAvatar(pick(pick(LOGO_CATEGORIES).emojis), pick(AVATAR_BGS))

export default function NewGroup() {
  const nav = useNavigate()
  const [name, setName] = useState('')
  const [ids, setIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [avatar, setAvatar] = useState<string | null>(randomLogo)
  const [chooser, setChooser] = useState(false)

  // une seule personne : pas de groupe, on ouvre la discussion à deux
  const solo = ids.length === 1
  const create = async () => {
    setBusy(true)
    if (solo) {
      const { data, error } = await supabase.rpc('get_or_create_dm', { friend: ids[0] })
      setBusy(false)
      if (error) return notify(errMsg(error))
      return nav(`/c/${data}`, { replace: true })
    }
    const { data, error } = await supabase.rpc('create_group', { group_name: name, member_ids: ids })
    if (error) { setBusy(false); return notify(errMsg(error)) }
    // logo choisi (le serveur en met un au hasard à la création)
    const { error: e2 } = await supabase.rpc('update_group_info', { conv: data, group_name: name, group_avatar: avatar })
    setBusy(false)
    if (e2) notify(`Logo non enregistré : ${errMsg(e2)}`)
    nav(`/c/${data}`, { replace: true })
  }

  return (
    <Screen header={<>
      <BackButton to="/" />
      <h1>Nouveau groupe</h1><span className="icon-btn" />
    </>} footer={
      <div className="footer-bar"><button className="btn primary wide" disabled={(!solo && !name.trim()) || busy} onClick={create}>
        {solo ? 'Ouvrir la discussion' : `Créer le groupe${ids.length ? ` (${ids.length + 1})` : ''}`}
      </button></div>
    }>
      <div className={`card form${solo ? '' : ' new-group-head'}`}>
        {!solo && <button className="new-group-logo" onClick={() => setChooser(true)} aria-label="Choisir le logo du groupe">
          <Avatar name={name || 'Groupe'} url={avatar} size={52} group />
          <span className="new-group-edit">Modifier</span>
        </button>}
        <LimitedInput placeholder="Nom du groupe" value={name} max={40} onChange={(e) => setName(e.target.value)} autoFocus />
      </div>
      {solo && <p className="muted small share-hint">Une seule personne : ce sera une discussion à deux, pas un groupe.</p>}
      <div className="section-title">Membres</div>
      <FriendPicker selected={ids} onChange={setIds} />
      <Sheet open={chooser} onClose={() => setChooser(false)} title="Logo du groupe" tall>
        <AvatarChooser name={name || 'Groupe'} value={avatar} group onChange={(url) => { setAvatar(url); setChooser(false) }} />
      </Sheet>
    </Screen>
  )
}
