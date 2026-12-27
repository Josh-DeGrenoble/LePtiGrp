import { useEffect, useRef, useState } from 'react'
import { LimitedInput } from './LimitedInput'
import { supabase, errMsg } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useE2EE } from '../lib/e2ee'
import { loadMyBank, saveMyBank, ibanError, cleanIban, formatIban, type Bank } from '../lib/iban'
import { daysIn, loadMyBirthday, MONTHS, saveMyBirthday, type Birthday } from '../lib/birthdays'
import { uploadAvatar } from '../lib/avatars'
import { Avatar } from './Avatar'
import { AvatarViewer } from './AvatarViewer'
import { ImageCropper } from './ImageCropper'
import { LogoPicker } from './LogoPicker'
import { Sheet } from './Sheet'
import { IconCamera, IconCheck, IconLock, IconSmile, IconUser } from './Icons'
import { ask, notify } from './Dialog'

type BdayDraft = { day: number; month: number; year: string; visible: boolean }
const NO_BDAY: BdayDraft = { day: 0, month: 0, year: '', visible: false }

/**
 * Fenêtre "Mon profil" : image (photo / logo / défaut), nom, anniversaire et IBAN (chiffré).
 * Tout est un brouillon validé par Enregistrer (Annuler = rien ne change).
 */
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
  // anniversaire : undefined = en chargement, illisible (hors ligne) ou base pas encore à jour → bloc masqué
  const [bday, setBday] = useState<Birthday | null | undefined>(undefined)
  const [bd, setBd] = useState<BdayDraft>(NO_BDAY)
  const [logos, setLogos] = useState(false)
  const [view, setView] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // à chaque ouverture : on repart du profil enregistré
  useEffect(() => {
    if (!open || !profile) return
    setName(profile.display_name); setAvatar(profile.avatar_url)
    setBank(undefined); setIban(''); setHolder('')
    setBday(undefined); setBd(NO_BDAY)
    loadMyBirthday(profile.id).then((b) => { setBday(b); setBd(b ? { ...b, year: b.year ? String(b.year) : '' } : NO_BDAY) }).catch(() => setBday(undefined))
    if (me) loadMyBank().then((b) => { setBank(b?.bank ?? null); setIban(b ? formatIban(b.bank.iban) : ''); setHolder(b?.bank.holder ?? '') }).catch(() => setBank(undefined))
  }, [open, !!me]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!profile) return null

  const clean = name.trim()
  const shown = clean || profile.display_name
  const profileChanged = (clean && clean !== profile.display_name) || avatar !== profile.avatar_url
  const ib = cleanIban(iban)
  const bankChanged = bank !== undefined && (ib !== (bank?.iban ?? '') || holder.trim() !== (bank?.holder ?? ''))
  const ibErr = ib ? ibanError(ib) : null
  const year = bd.year ? Number(bd.year) : null
  const thisYear = new Date().getFullYear()
  const newBday: Birthday | null = bd.day && bd.month ? { day: bd.day, month: bd.month, year, visible: bd.visible } : null
  const bdayChanged = bday !== undefined && (newBday && bday ? (['day', 'month', 'year', 'visible'] as const).some((k) => newBday[k] !== bday[k]) : !!newBday !== !!bday)
  const bdayErr = bday === undefined ? null
    : !!bd.day !== !!bd.month || (year && !newBday) ? 'Choisis le jour et le mois.'
    : newBday && newBday.day > daysIn(newBday.month, year) ? "Cette date n'existe pas." : null
  const changed = profileChanged || bankChanged || bdayChanged || !!bdayErr
  const save = async () => {
    if (!clean) return notify('Ton nom ne peut pas être vide.')
    if (bankChanged && ibErr) return notify(ibErr)
    if (bdayErr) return notify(bdayErr)
    if (bankChanged && !ib && bank && !(await ask('Effacer ton IBAN ? Il disparaîtra aussi des Comptes où tu l\'affiches.'))) return
    setBusy(true)
    try {
      if (profileChanged) {
        const { error } = await supabase.from('profiles').update({ display_name: clean, avatar_url: avatar }).eq('id', profile.id)
        if (error) throw error
        await refreshProfile()
      }
      if (bdayChanged) await saveMyBirthday(profile.id, newBday)
      if (bankChanged) await saveMyBank(ib ? { iban: ib, holder: holder.trim() } : null)
      onClose()
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }
  const close = async () => { if (!changed || await ask('Abandonner tes modifications ?')) onClose() }
  // photo recadrée : envoyée tout de suite, mais le profil ne change qu'à l'enregistrement
  const upload = async (blob: Blob) => {
    setUploading(true)
    try { setAvatar(await uploadAvatar(profile.id, blob)); setFile(null) }
    catch (e) { notify(`Envoi impossible : ${errMsg(e)}`) }
    finally { setUploading(false) }
  }
  const ibanState = !ib ? null : ibErr ? (ib.length >= 15 ? 'bad' : null) : 'ok'

  return (
    <>
    <Sheet open={open} onClose={close} title="Mon profil" form tall>
      <div className="pe-hero">
        <button className="avatar-zoom pe-avatar" onClick={() => setView(true)} aria-label="Voir en grand">
          <Avatar name={shown} url={avatar} size={104} />
        </button>
        <div className="pe-name">{shown}</div>
        <div className="pe-actions">
          <button className="pe-action" onClick={() => input.current?.click()}><IconCamera size={20} /><span>Photo</span></button>
          <button className="pe-action" onClick={() => setLogos(true)}><IconSmile size={20} /><span>Logo</span></button>
          <button className="pe-action" onClick={() => setAvatar(null)} disabled={!avatar}><IconUser size={20} /><span>Défaut</span></button>
        </div>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }} />
      </div>

      <div className="sheet-section">Nom</div>
      <div className="pe-card">
        <LimitedInput value={name} onChange={(e) => setName(e.target.value)} max={30} placeholder="Ton nom" aria-label="Ton nom" />
      </div>

      {bday !== undefined && <>
        <div className="sheet-section">Anniversaire <span className="pe-opt">facultatif</span></div>
        <div className="pe-card">
          <div className="bday-row">
            <select value={bd.day} onChange={(e) => setBd({ ...bd, day: Number(e.target.value) })} aria-label="Jour">
              <option value={0}>Jour</option>
              {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
            </select>
            <select value={bd.month} onChange={(e) => setBd({ ...bd, month: Number(e.target.value) })} aria-label="Mois">
              <option value={0}>Mois</option>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
            <select value={bd.year} onChange={(e) => setBd({ ...bd, year: e.target.value })} aria-label="Année (facultative)">
              <option value="">Année</option>
              {Array.from({ length: thisYear - 1919 }, (_, i) => <option key={i} value={thisYear - i}>{thisYear - i}</option>)}
            </select>
          </div>
          {bdayErr && <p className="error pe-err">{bdayErr}</p>}
          <label className="toggle-row">
            <span>Visible par mes amis</span>
            <input type="checkbox" checked={bd.visible} onChange={(e) => setBd({ ...bd, visible: e.target.checked })} disabled={!newBday} />
            <span className="toggle" />
          </label>
          <p className="pe-note">{bd.visible && newBday ? `Affiché dans le calendrier de tes amis${year ? ', avec ton âge' : ''}.` : 'Pour l\'instant, toi seul le vois.'} L'année est facultative (elle sert à afficher ton âge).</p>
        </div>
      </>}

      <div className="sheet-section">IBAN pour te faire rembourser <span className="pe-opt">facultatif</span></div>
      <div className="pe-card">
        {bank === undefined
          ? <p className="muted small pe-wait">{me ? 'Chargement…' : 'Déverrouille le chiffrement pour gérer ton IBAN.'}</p>
          : <>
            <div className={`pe-iban${ibanState ? ` ${ibanState}` : ''}`}>
              <input className="iban-input" value={iban} placeholder="FR76 XXXX XXXX XXXX XXXX XXXX XXX" aria-label="IBAN"
                autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoComplete="off" inputMode="text" maxLength={42}
                onChange={(e) => setIban(formatIban(e.target.value.replace(/[^A-Za-z0-9 ]/g, '')))} />
              {ibanState === 'ok' && <span className="pe-iban-ok" aria-label="IBAN valide"><IconCheck size={16} /></span>}
            </div>
            {ibanState === 'bad' && <p className="error pe-err">{ibErr}</p>}
            <LimitedInput value={holder} onChange={(e) => setHolder(e.target.value)} max={60} placeholder="Titulaire (si différent de ton nom)" aria-label="Titulaire du compte" />
          </>}
        <p className="pe-note"><IconLock size={14} /> Chiffré de bout en bout. Visible seulement dans les Comptes où tu choisis de l'afficher.</p>
      </div>

      <div className="profile-save">
        <button className="btn" onClick={close}>Annuler</button>
        <button className="btn primary" onClick={save} disabled={!changed || busy || uploading || !!bdayErr || (bankChanged && !!ibErr)}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </div>
    </Sheet>

    {/* pop-ups au-dessus, hors de la fenêtre (sinon ses gestes de fermeture s'en mêlent) */}
    {open && view && <AvatarViewer name={shown} url={avatar} onClose={() => setView(false)} />}
    <LogoPicker open={open && logos} value={avatar} onClose={() => setLogos(false)} onPick={(url) => { setAvatar(url); setLogos(false) }} />
    <Sheet open={open && !!file} onClose={() => { if (!uploading) setFile(null) }} title="Recadrer la photo" tall>
      {file && (uploading ? <p className="center muted">Envoi…</p> : <ImageCropper file={file} onCancel={() => setFile(null)} onDone={upload} />)}
    </Sheet>
    </>
  )
}
