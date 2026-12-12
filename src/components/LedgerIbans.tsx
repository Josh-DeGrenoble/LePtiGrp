import { useEffect, useState } from 'react'
import { Toggle } from './Sheet'
import { notify } from './Dialog'
import { IconCheck, IconCopy, IconEye, IconEyeOff } from './Icons'
import { ProfileEditor } from './ProfileEditor'
import { supabase, errMsg, type Profile, liveChannel } from '../lib/supabase'
import { useE2EE } from '../lib/e2ee'
import { loadLedgerIbans, loadMyBank, setSharing, syncSharing, formatIban, copyIban, type LedgerIbans, type SharedIban } from '../lib/iban'

/** IBAN affichés dans des Comptes (chiffrés, gardés en mémoire seulement) */
export function useLedgerIbans(ledgerId: string, people: string[], enabled: boolean) {
  const { me } = useE2EE()
  const [data, setData] = useState<LedgerIbans>({ list: [], sharing: false, rows: [] })
  const key = people.slice().sort().join()
  const load = async () => {
    try {
      const d = await loadLedgerIbans(ledgerId)
      setData(d)
      // j'affiche le mien : nouveaux participants, clé changée… on remet à jour en arrière-plan
      if (d.sharing) syncSharing(ledgerId, people, d.rows).then(async () => setData(await loadLedgerIbans(ledgerId))).catch(() => null)
    } catch { /* hors ligne : rien à afficher */ }
  }
  useEffect(() => {
    if (!enabled || !me) return
    load()
    const ch = liveChannel(`ibans-${ledgerId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ledger_ibans', filter: `ledger_id=eq.${ledgerId}` }, () => { loadLedgerIbans(ledgerId).then(setData).catch(() => null) })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [ledgerId, key, enabled, !!me]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ...data, reload: load }
}

/** IBAN d'une personne, déplié sous sa ligne quand on touche « IBAN » : titulaire, numéro complet, copier */
/** IBAN masqué (4 premiers et 4 derniers caractères) : affiché en entier au toucher, remasqué après 20 s */
const maskIban = (iban: string) => formatIban(iban.slice(0, 4) + '•'.repeat(Math.max(0, iban.length - 8)) + iban.slice(-4))
export function IbanDetails({ iban }: { iban: SharedIban }) {
  const [copied, setCopied] = useState(false)
  const [shown, setShown] = useState(false)
  useEffect(() => { if (!shown) return; const t = setTimeout(() => setShown(false), 20000); return () => clearTimeout(t) }, [shown])
  const copy = async () => { await copyIban(iban.iban); setCopied(true); setTimeout(() => setCopied(false), 2000) }
  return (
    <div className="iban-details fade-in">
      <div className="iban-main">
        {iban.holder && <small>Titulaire : {iban.holder}</small>}
        <button className="iban-num iban-reveal" onClick={() => setShown(!shown)} aria-label={shown ? 'Masquer l\'IBAN' : 'Afficher l\'IBAN en entier'}>
          {shown ? formatIban(iban.iban) : maskIban(iban.iban)}{shown ? <IconEyeOff size={15} /> : <IconEye size={15} />}
        </button>
        {!iban.verified && <small className="iban-warn">⚠️ Signature non vérifiée : demande-lui de confirmer avant de virer.</small>}
      </div>
      {iban.verified && <button className="iban-copy" onClick={copy}>{copied ? <><IconCheck size={16} /> Copié</> : <><IconCopy size={16} /> Copier</>}</button>}
    </div>
  )
}

/** Mon IBAN dans ces Comptes : interrupteur « Afficher mon IBAN » (ou lien pour l'ajouter au profil) */
export function MyIbanSwitch({ ledgerId, people, me, ibans, ro }: {
  ledgerId: string; people: Profile[]; me: string; ibans: ReturnType<typeof useLedgerIbans>; ro: boolean
}) {
  const { me: id } = useE2EE()
  const [hasBank, setHasBank] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [editProfile, setEditProfile] = useState(false)
  useEffect(() => { if (id) loadMyBank().then((b) => setHasBank(!!b)).catch(() => setHasBank(null)) }, [id, editProfile])

  const toggle = async (on: boolean) => {
    setBusy(true)
    try { await setSharing(ledgerId, people.map((p) => p.id).filter((p) => p !== me), on); await ibans.reload() }
    catch (e) { notify(errMsg(e)) }
    setBusy(false)
  }

  return <>
    {!id ? <p className="muted small ledger-note">Déverrouille le chiffrement pour voir les IBAN.</p>
      : hasBank === false ? <button className="ledger-action" onClick={() => setEditProfile(true)} disabled={ro}><span>➕ Ajouter mon IBAN à mon profil</span></button>
      : <div className="iban-toggle"><Toggle label="Montrer mon IBAN aux autres" checked={ibans.sharing} disabled={busy || ro || hasBank === null} onChange={toggle} /></div>}
    <ProfileEditor open={editProfile} onClose={() => setEditProfile(false)} />
  </>
}
