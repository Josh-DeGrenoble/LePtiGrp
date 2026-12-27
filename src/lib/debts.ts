/** État des Comptes envoyé dans le chat : qui doit combien à qui, au moment de l'envoi.
 *  L'IBAN n'est JAMAIS dans le message : chacun le lit dans les Comptes, s'il y a droit et s'il est encore affiché. */
import type { DebtRef } from './crypto/core'
import { loadLedgerIbans, type SharedIban } from './iban'
import { euro } from './tools'

export type Debt = DebtRef['t'][number]

/** « Tu dois 12 € à Léa », « Léa te doit 12 € », « Tom doit 12 € à Léa » selon qui regarde */
export function debtLine(d: Debt, me: string | null, nameOf: (uid: string, fallback: string) => string = (_, n) => n) {
  const sum = euro(d.c / 100)
  if (d.f === me) return `Tu dois ${sum} à ${nameOf(d.to, d.tn)}`
  if (d.to === me) return `${nameOf(d.f, d.fn)} te doit ${sum}`
  return `${nameOf(d.f, d.fn)} doit ${sum} à ${nameOf(d.to, d.tn)}`
}

/** Texte du message (notif, aperçu, copie, anciennes versions de l'appli) ; `reader` = l'ami à qui on écrit en privé */
export function debtText(ref: DebtRef, reader: string | null = null) {
  const lines = ref.t.map((d) => debtLine(d, reader))
  if (lines.length === 1) return `💶 ${ref.n} : ${reader ? lines[0].replace(/^Tu/, 'tu') : lines[0]}`
  return `💶 ${ref.n}\n${lines.map((l) => `• ${l}`).join('\n')}`.slice(0, 4000)
}

// Une seule lecture par compte pour toutes les cartes affichées (en mémoire, 1 min)
const seen = new Map<string, { at: number; list: Promise<SharedIban[]> }>()
export function ibansOf(ledger: string) {
  const hit = seen.get(ledger)
  if (hit && Date.now() - hit.at < 60e3) return hit.list
  const list = loadLedgerIbans(ledger).then((d) => d.list)
  seen.set(ledger, { at: Date.now(), list })
  list.catch(() => seen.delete(ledger))
  return list
}
