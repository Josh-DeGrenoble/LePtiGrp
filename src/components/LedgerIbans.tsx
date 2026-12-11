import { useEffect, useState } from 'react'
import { Avatar } from './Avatar'
import { Toggle } from './Sheet'
import { notify } from './Dialog'
import { IconCheck, IconCopy } from './Icons'
import { ProfileEditor } from './ProfileEditor'
import { supabase, errMsg, type Profile, liveChannel } from '../lib/supabase'
import { useE2EE } from '../lib/e2ee'
import { loadLedgerIbans, loadMyBank, setSharing, syncSharing, formatIban, maskIban, copyIban, type LedgerIbans, type SharedIban } from '../lib/iban'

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

/** Une ligne : avatar, nom, IBAN masqué (toucher pour tout voir), bouton copier */
function IbanRow({ person, iban, mine }: { person?: Profile; iban: SharedIban; mine: boolean }) {
  const [shown, setShown] = useState(false)
  const [copied, setCopied] = useState(false)
  const copy = async () => { await copyIban(iban.iban); setCopied(true); setTimeout(() => setCopied(false), 2000) }
  const name = mine ? 'Moi' : person?.display_name ?? '?'
  return (
    <div className="settings-row iban-row">
      <Avatar name={person?.display_name ?? '?'} url={person?.avatar_url ?? null} size={32} />
      <div className="iban-main">
        <b>{name}{iban.holder && <small> · {iban.holder}</small>}</b>
        <button className="iban-num" onClick={() => setShown(!shown)} aria-label={shown ? 'Masquer l\'IBAN' : 'Voir tout l\'IBAN'}>
          {shown ? formatIban(iban.iban) : maskIban(iban.iban)}
        </button>
        {!iban.verified && <small className="iban-warn">⚠️ Signature non vérifiée : demande-lui de confirmer avant de virer.</small>}
      </div>
      {iban.verified && <button className="icon-btn" onClick={copy} aria-label="Copier l'IBAN">{copied ? <IconCheck /> : <IconCopy />}</button>}
    </div>
  )
}

/** Bloc « IBAN pour se rembourser » des Comptes partagés */
export function IbanSection({ ledgerId, people, me, ibans, ro }: {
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
  // les autres d'abord, le mien à la fin
  const list = [...ibans.list].sort((a, b) => Number(a.owner === me) - Number(b.owner === me))

  return <>
    <div className="section-title">IBAN pour se rembourser</div>
    <div className="list-card">
      {list.map((i) => <IbanRow key={i.owner} iban={i} mine={i.owner === me} person={people.find((p) => p.id === i.owner)} />)}
      {!id ? <p className="muted small share-hint">Déverrouille le chiffrement pour voir les IBAN.</p>
        : hasBank === false ? <button className="settings-row" onClick={() => setEditProfile(true)} disabled={ro}><span>➕ Ajouter mon IBAN dans mon profil</span></button>
        : <div className="iban-toggle"><Toggle label="Afficher mon IBAN ici" checked={ibans.sharing} disabled={busy || ro || hasBank === null} onChange={toggle} /></div>}
    </div>
    <p className="muted small share-hint">🔒 Chiffré de bout en bout : seuls les participants de ces Comptes le voient, et seulement si tu l'affiches.</p>
    <ProfileEditor open={editProfile} onClose={() => setEditProfile(false)} />
  </>
}
