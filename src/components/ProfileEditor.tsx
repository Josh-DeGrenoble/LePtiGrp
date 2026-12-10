import { useEffect, useState } from 'react'
import { LimitedInput } from './LimitedInput'
import { supabase, errMsg } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { AvatarChooser } from './AvatarChooser'
import { Sheet } from './Sheet'
import { ask, notify } from './Dialog'

/** Fenêtre "Mon profil" : photo et nom, validés par le bouton Enregistrer */
export function ProfileEditor({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile, refreshProfile } = useAuth()
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // à chaque ouverture : on repart du profil enregistré
  useEffect(() => { if (open && profile) { setName(profile.display_name); setAvatar(profile.avatar_url) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!profile) return null

  const clean = name.trim()
  const changed = (clean && clean !== profile.display_name) || avatar !== profile.avatar_url
  const save = async () => {
    if (!clean) return notify('Ton nom ne peut pas être vide.')
    setBusy(true)
    const { error } = await supabase.from('profiles').update({ display_name: clean, avatar_url: avatar }).eq('id', profile.id)
    setBusy(false)
    if (error) return notify(errMsg(error))
    await refreshProfile()
    onClose()
  }
  const close = async () => { if (!changed || await ask('Abandonner tes modifications ?')) onClose() }

  return (
    <Sheet open={open} onClose={close} title="Mon profil" tall>
      <AvatarChooser name={clean || profile.display_name} value={avatar} onChange={setAvatar}>
        <LimitedInput value={name} onChange={(e) => setName(e.target.value)} max={30} placeholder="Ton nom" />
      </AvatarChooser>
      <div className="profile-save">
        <button className="btn" onClick={close}>Annuler</button>
        <button className="btn primary" onClick={save} disabled={!changed || busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </Sheet>
  )
}
