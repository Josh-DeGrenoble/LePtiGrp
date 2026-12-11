import { useEffect, useState } from 'react'
import { LimitedInput } from './LimitedInput'
import { supabase, errMsg } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useE2EE } from '../lib/e2ee'
import { loadMyBank, saveMyBank, ibanError, cleanIban, formatIban, type Bank } from '../lib/iban'
import { AvatarChooser } from './AvatarChooser'
import { Sheet } from './Sheet'
import { ask, notify } from './Dialog'

/** Fenêtre "Mon profil" : photo, nom et IBAN (chiffré), validés par le bouton Enregistrer */
export function ProfileEditor({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { profile, refreshProfile } = useAuth()
  const { me } = useE2EE()
  const [name, setName] = useState('')
  const [avatar, setAvatar] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // IBAN : undefined = en chargement / illisible (chiffrement pas prêt, hors ligne)
  const [bank, setBank] = useState<Bank | null | undefined>(undefined)
  const [iban, setIban] = useState('')
  const [holder, setHolder] = useState('')
  // à chaque ouverture : on repart du profil enregistré
  useEffect(() => {
    if (!open || !profile) return
    setName(profile.display_name); setAvatar(profile.avatar_url)
    setBank(undefined); setIban(''); setHolder('')
    if (me) loadMyBank().then((b) => { setBank(b?.bank ?? null); setIban(b ? formatIban(b.bank.iban) : ''); setHolder(b?.bank.holder ?? '') }).catch(() => setBank(undefined))
  }, [open, !!me]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!profile) return null

  const clean = name.trim()
  const profileChanged = (clean && clean !== profile.display_name) || avatar !== profile.avatar_url
  const ib = cleanIban(iban)
  const bankChanged = bank !== undefined && (ib !== (bank?.iban ?? '') || holder.trim() !== (bank?.holder ?? ''))
  const ibErr = ib ? ibanError(ib) : null
  const changed = profileChanged || bankChanged
  const save = async () => {
    if (!clean) return notify('Ton nom ne peut pas être vide.')
    if (bankChanged && ibErr) return notify(ibErr)
    if (bankChanged && !ib && bank && !(await ask('Effacer ton IBAN ? Il disparaîtra aussi des Comptes où tu l\'affiches.'))) return
    setBusy(true)
    try {
      if (profileChanged) {
        const { error } = await supabase.from('profiles').update({ display_name: clean, avatar_url: avatar }).eq('id', profile.id)
        if (error) throw error
        await refreshProfile()
      }
      if (bankChanged) await saveMyBank(ib ? { iban: ib, holder: holder.trim() } : null)
      onClose()
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }
  const close = async () => { if (!changed || await ask('Abandonner tes modifications ?')) onClose() }

  return (
    <Sheet open={open} onClose={close} title="Mon profil" tall>
      <AvatarChooser name={clean || profile.display_name} value={avatar} onChange={setAvatar}>
        <LimitedInput value={name} onChange={(e) => setName(e.target.value)} max={30} placeholder="Ton nom" />
        <div className="sheet-section">IBAN pour te faire rembourser (facultatif)</div>
        {bank === undefined
          ? <p className="muted small share-hint">{me ? 'Chargement…' : 'Déverrouille le chiffrement pour gérer ton IBAN.'}</p>
          : <div className="iban-fields">
            <input className="iban-input" value={iban} placeholder="FR76 XXXX XXXX XXXX XXXX XXXX XXX" aria-label="IBAN"
              autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="off" inputMode="text" maxLength={42}
              onChange={(e) => setIban(formatIban(e.target.value.replace(/[^A-Za-z0-9 ]/g, '')))} />
            {ib && ibErr && ib.length >= 15 && <p className="error">{ibErr}</p>}
            <LimitedInput value={holder} onChange={(e) => setHolder(e.target.value)} max={60} placeholder="Titulaire du compte (si différent de ton nom)" />
            <p className="muted small">🔒 Chiffré de bout en bout. Personne ne le voit, sauf dans les Comptes où tu choisis de l'afficher.</p>
          </div>}
      </AvatarChooser>
      <div className="profile-save">
        <button className="btn" onClick={close}>Annuler</button>
        <button className="btn primary" onClick={save} disabled={!changed || busy || (bankChanged && !!ibErr)}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </Sheet>
  )
}
