import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { resetPassword } from '../lib/e2ee'
import { errMsg } from '../lib/supabase'
import { signOut, useAuth } from '../lib/auth'
import { ask, notify } from '../components/Dialog'
import { PasswordInput } from '../components/PasswordInput'

/** Ouvert par le lien « mot de passe oublié » reçu par mail : choix du nouveau mot de passe */
export default function ResetPassword({ uid }: { uid: string }) {
  const { endRecovery } = useAuth()
  const nav = useNavigate()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  const go = async (e: React.FormEvent) => {
    e.preventDefault()
    if (lock.current) return
    if (pw !== pw2) return setErr('Les deux mots de passe ne correspondent pas')
    lock.current = true
    if (!(await ask('Changer ton mot de passe ? Tes anciens messages chiffrés deviendront illisibles pour toujours.'))) { lock.current = false; return }
    setBusy(true); setErr('')
    try {
      await resetPassword(uid, pw)
      endRecovery(); nav('/', { replace: true })
      notify('Mot de passe changé ✓')
    } catch (x) { setErr(errMsg(x)); setBusy(false) } finally { lock.current = false }
  }
  const cancel = async () => { endRecovery(); await signOut(); nav('/', { replace: true }) }

  return (
    <form className="login e2ee" onSubmit={go}>
      <h1>🔑 Nouveau mot de passe</h1>
      <ul className="e2ee-points">
        <li>⚠️ Tes messages sont chiffrés avec ton ancien mot de passe : <b>en le réinitialisant, tes anciens messages deviennent illisibles</b>, pour toi comme pour nous.</li>
        <li>✅ Tes amis, groupes, outils (comptes, listes, sondages…) et photos de profil sont gardés.</li>
        <li>🔐 Tes amis verront que ta clé de sécurité a changé.</li>
      </ul>
      <PasswordInput value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Nouveau mot de passe" autoComplete="new-password" required minLength={8} autoFocus />
      <PasswordInput value={pw2} onChange={(e) => setPw2(e.target.value)} placeholder="Confirme le mot de passe" autoComplete="new-password" required />
      <p className={`pw-rule${pw.length >= 8 ? ' ok' : ''}`}>{pw.length >= 8 ? '✓' : '○'} 8 caractères minimum</p>
      {pw2 && pw !== pw2 && <p className="error">Les deux mots de passe ne correspondent pas</p>}
      {err && <p className="error">{err}</p>}
      <button className="btn primary" disabled={busy || pw.length < 8 || pw !== pw2}>{busy ? 'Connexion sécurisée…' : 'Changer le mot de passe'}</button>
      <button type="button" className="link" disabled={busy} onClick={cancel}>Annuler</button>
    </form>
  )
}
