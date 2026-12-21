import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ToolIcon } from './ToolIcon'
import { IconCheck, IconCopy } from './Icons'
import { notify } from './Dialog'
import type { DebtRef } from '../lib/crypto/core'
import { debtLine, ibansOf } from '../lib/debts'
import { copyIban, type SharedIban } from '../lib/iban'
import { useE2EE } from '../lib/e2ee'

/** Message « état des comptes » : qui doit combien à qui ; « Copier l'IBAN » pour celui qui doit de l'argent */
export function DebtCard({ debts, me, conv, names }: { debts: DebtRef; me: string; conv: string; names?: Map<string, string> }) {
  const nav = useNavigate()
  const { me: keys } = useE2EE()
  const [ibans, setIbans] = useState<SharedIban[] | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const iOwe = debts.t.some((d) => d.f === me)
  useEffect(() => {
    if (!iOwe || !keys) return
    let alive = true
    ibansOf(debts.l).then((l) => { if (alive) setIbans(l) }).catch(() => { /* hors ligne : pas de bouton */ })
    return () => { alive = false }
  }, [debts.l, iOwe, keys])
  // nom connu dans la conv d'abord (celui du message vient de l'expéditeur)
  const nameOf = (uid: string, sent: string) => names?.get(uid) ?? sent
  const rows = [...debts.t].sort((a, b) => Number(b.f === me) - Number(a.f === me))

  const copy = async (i: SharedIban) => {
    try { await copyIban(i.iban) } catch { return notify('Copie impossible : ouvre les Comptes pour voir l\'IBAN.') }
    setCopied(i.owner); setTimeout(() => setCopied(null), 2000)
  }
  return (
    <div className="debt-card">
      <button className="debt-head" onClick={() => nav(`/accounts/${debts.l}`, { state: { from: `/c/${conv}`, root: `/c/${conv}` } })} aria-label={`Ouvrir les comptes ${debts.n}`}>
        <ToolIcon kind="accounts" size={16} /><b>{debts.n}</b><span aria-hidden>›</span>
      </button>
      {rows.map((d) => {
        const iban = d.f === me ? ibans?.find((i) => i.owner === d.to && i.verified) : undefined
        return <div key={`${d.f}-${d.to}`} className={`debt-row${d.f === me ? ' mine' : ''}`}>
          <span>{debtLine(d, me, nameOf)}</span>
          {iban && <>
            <button className="debt-iban" onClick={() => copy(iban)}>{copied === d.to ? <><IconCheck size={15} /> IBAN copié</> : <><IconCopy size={15} /> Copier l'IBAN</>}</button>
            {iban.holder && <small>Titulaire : {iban.holder}</small>}
          </>}
          {d.f === me && ibans && !iban && <small>IBAN pas encore partagé</small>}
        </div>
      })}
    </div>
  )
}
