import { useEffect, useState } from 'react'
import { Sheet } from './Sheet'
import { SRow } from './SettingsRow'
import { IconCheck, IconClose, IconLock, IconShield } from './Icons'
import { dismissKeyChange, isVerified, keyChangedAt, safetyCodeOf, setVerified, usePins } from '../lib/e2ee'
import type { Member } from '../lib/supabase'

/** Code de sécurité d'un compte : 6 groupes de 5 chiffres, identiques sur les deux téléphones si personne n'a triché */
function Code({ uid }: { uid: string }) {
  const [code, setCode] = useState<string | null | undefined>(undefined)
  useEffect(() => { let ok = true; safetyCodeOf(uid).then((c) => { if (ok) setCode(c) }).catch(() => ok && setCode(null)); return () => { ok = false } }, [uid])
  if (code === undefined) return <p className="safety-code sk" aria-busy="true">&nbsp;</p>
  if (!code) return <p className="muted small">Pas encore de clé de chiffrement pour ce compte.</p>
  return <p className="safety-code" aria-label={`Code de sécurité : ${code}`}>{code}</p>
}

/** Pop-up « Code de sécurité » : celui de la personne (à comparer avec son téléphone) et le mien */
export function SafetySheet({ uid, name, me, onClose }: { uid: string | null; name: string; me: string; onClose: () => void }) {
  usePins()
  if (!uid) return null
  const verified = isVerified(uid)
  return (
    <Sheet open onClose={onClose} title="Code de sécurité">
      <div className="safety">
        <p className="small">Ouvre ce code avec {name}, à côté de toi ou au téléphone : sur son téléphone, « Mon code de sécurité » (Paramètres &gt; Chiffrement) doit afficher <b>exactement</b> les mêmes chiffres. Sinon, quelqu'un peut lire vos messages.</p>
        <h3>Code de {name}</h3>
        <Code uid={uid} />
        <h3>Mon code</h3>
        <Code uid={me} />
        {verified
          ? <p className="safety-ok"><IconCheck size={16} /> Vérifié. Si sa clé change, tu seras prévenu.</p>
          : <button className="btn primary wide" onClick={() => { setVerified(uid, true); dismissKeyChange(uid) }}>Les codes sont identiques</button>}
        {verified && <button className="btn wide" onClick={() => setVerified(uid, false)}>Retirer la vérification</button>}
      </div>
    </Sheet>
  )
}

/** Paramètres > Chiffrement : mon propre code, à montrer aux autres */
export function MySafetyRow({ me }: { me: string }) {
  const [open, setOpen] = useState(false)
  return <>
    <SRow icon={<IconShield size={20} />} label="Mon code de sécurité" sub="À comparer avec un ami pour vérifier le chiffrement" onClick={() => setOpen(true)} />
    <Sheet open={open} onClose={() => setOpen(false)} title="Mon code de sécurité">
      <div className="safety">
        <p className="small">Dans la conv avec un ami, « Code de sécurité » affiche ton code sur son téléphone : il doit être identique à celui-ci.</p>
        <Code uid={me} />
      </div>
    </Sheet>
  </>
}

/** Profil d'un ami (conv à deux) : ligne « Code de sécurité » + état vérifié */
export function SafetyRow({ uid, name, me }: { uid: string; name: string; me: string }) {
  usePins()
  const [open, setOpen] = useState(false)
  const verified = isVerified(uid)
  return <>
    <SRow icon={<IconLock size={20} />} label="Code de sécurité" sub={verified ? 'Vérifié' : 'Pas encore vérifié'} onClick={() => setOpen(true)} />
    {open && <SafetySheet uid={uid} name={name} me={me} onClose={() => setOpen(false)} />}
  </>
}

/** Chat : « La clé de X a changé » tant qu'on ne l'a pas vue (nouveau téléphone, mot de passe réinitialisé… ou attaque) */
export function KeyChangeBar({ members, me }: { members: Member[]; me: string }) {
  usePins()
  const [check, setCheck] = useState<Member | null>(null)
  const changed = members.filter((m) => m.user_id !== me && m.profiles && keyChangedAt(m.user_id))
  if (!changed.length && !check) return null
  const m = changed[0]
  const name = (x: Member) => x.profiles?.display_name ?? '?'
  return <>
    {m && <div className="key-change fade-in" role="status">
      <IconLock size={16} />
      <span>La clé de chiffrement de <b>{name(m)}</b>{changed.length > 1 ? ` (et ${changed.length - 1} autre${changed.length > 2 ? 's' : ''})` : ''} a changé : nouveau téléphone ou mot de passe réinitialisé. Si ce n'est pas le cas, vérifie son code.</span>
      <button className="btn small" onClick={() => setCheck(m)}>Vérifier</button>
      <button className="icon-btn" onClick={() => dismissKeyChange(m.user_id)} aria-label="J'ai compris"><IconClose size={16} /></button>
    </div>}
    {check && <SafetySheet uid={check.user_id} name={name(check)} me={me} onClose={() => setCheck(null)} />}
  </>
}
