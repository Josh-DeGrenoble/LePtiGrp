/** IBAN pour se faire rembourser : chiffré de bout en bout (scellé pour chaque destinataire, signé par moi).
 *  Le serveur ne voit jamais un IBAN en clair (supabase/iban.sql). */
import { supabase } from './supabase'
import { identityReady, fetchKeys, latestKey, isTrustedKey } from './e2ee'
import { sealNote, openNote, sigOk, b64 } from './crypto/core'

export type Bank = { iban: string; holder: string }
export type SharedIban = Bank & { owner: string; verified: boolean }
type Row = { ledger_id: string; owner_id: string; recipient_id: string; pk: string; box: string; sealed_at: string }

// ---------- Format ----------

/** Longueur officielle des pays les plus courants (les autres : 15 à 34 caractères) */
const LENGTHS: Record<string, number> = {
  FR: 27, MC: 27, BE: 16, LU: 20, CH: 21, DE: 22, ES: 24, IT: 27, PT: 25, NL: 18, GB: 22, IE: 22, AT: 20,
  AD: 24, GP: 27, MQ: 27, RE: 27, GF: 27, YT: 27, NC: 27, PF: 27, PM: 27, LI: 21, DK: 18, FI: 18, SE: 24, NO: 15, PL: 28,
}
export const cleanIban = (s: string) => s.replace(/[\s.-]/g, '').toUpperCase()
export const formatIban = (s: string) => cleanIban(s).replace(/(.{4})(?=.)/g, '$1 ')
export const copyIban = async (iban: string) => { await navigator.clipboard?.writeText(cleanIban(iban)) }
/** FR76 •••• 1234 */
export const maskIban = (s: string) => { const c = cleanIban(s); return `${c.slice(0, 4)} •••• ${c.slice(-4)}` }

/** null = valide, sinon le message d'erreur (clé de contrôle mod 97) */
export function ibanError(raw: string): string | null {
  const s = cleanIban(raw)
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s)) return 'Un IBAN commence par 2 lettres et 2 chiffres (ex. : FR76…).'
  const len = LENGTHS[s.slice(0, 2)]
  if (len ? s.length !== len : s.length < 15 || s.length > 34) return len ? `Un IBAN ${s.slice(0, 2)} fait ${len} caractères (ici ${s.length}).` : 'Longueur d\'IBAN incorrecte.'
  const digits = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))
  let r = 0
  for (const ch of digits) r = (r * 10 + Number(ch)) % 97
  return r === 1 ? null : 'Cet IBAN contient une faute de frappe (clé de contrôle fausse).'
}

// ---------- Mon IBAN (lisible par moi seul) ----------

const bankCtx = (uid: string) => `iban:v1|me|${uid}`
const shareCtx = (r: Pick<Row, 'ledger_id' | 'owner_id' | 'recipient_id'>) => `iban:v1|${r.ledger_id}|${r.owner_id}|${r.recipient_id}`
const parse = (t: string): Bank | null => {
  try { const o = JSON.parse(t); return typeof o?.i === 'string' ? { iban: o.i, holder: typeof o.h === 'string' ? o.h : '' } : null } catch { return null }
}
const text = (b: Bank) => JSON.stringify({ i: cleanIban(b.iban), h: b.holder.trim() })

/** undefined = pas encore chargé ; null = pas d'IBAN (gardé en mémoire seulement, jamais en clair sur le téléphone) */
let mine: { bank: Bank; updated_at: string } | null | undefined

export async function loadMyBank(): Promise<{ bank: Bank; updated_at: string } | null> {
  const me = await identityReady()
  if (!me) throw new Error('Chiffrement pas prêt')
  const { data, error } = await supabase.from('bank_accounts').select('box, updated_at').eq('user_id', me.uid).maybeSingle()
  if (error) throw error
  if (!data) return (mine = null)
  const n = openNote(me, data.box)
  const bank = n && sigOk(n.s, `${bankCtx(me.uid)}|${n.t}`, b64(me.signPk)) ? parse(n.t) : null
  return (mine = bank ? { bank, updated_at: data.updated_at } : null)
}

/** Enregistre (ou efface avec null) mon IBAN, puis met à jour toutes les copies déjà partagées */
export async function saveMyBank(bank: Bank | null) {
  const me = await identityReady()
  if (!me) throw new Error('Chiffrement pas prêt')
  if (!bank) {
    const a = await supabase.from('ledger_ibans').delete().eq('owner_id', me.uid)
    if (a.error) throw a.error
    const b = await supabase.from('bank_accounts').delete().eq('user_id', me.uid)
    if (b.error) throw b.error
    mine = null
    return
  }
  const updated_at = new Date().toISOString()
  const t = text(bank)
  const { error } = await supabase.from('bank_accounts').upsert({ user_id: me.uid, box: sealNote(me, b64(me.boxPk), bankCtx(me.uid), t), updated_at })
  if (error) throw error
  mine = { bank: parse(t)!, updated_at }
  // copies déjà données : on les rescelle pour les mêmes personnes
  const { data } = await supabase.from('ledger_ibans').select('ledger_id, owner_id, recipient_id').eq('owner_id', me.uid)
  const rows = (data ?? []) as Row[]
  if (rows.length) await reseal(rows.map((r) => ({ ledger: r.ledger_id, recipient: r.recipient_id })))
}

/** Scelle mon IBAN pour chaque destinataire (sa clé publique la plus récente) */
async function reseal(targets: { ledger: string; recipient: string }[]) {
  const me = await identityReady()
  if (!me || !mine) return
  await fetchKeys([...new Set(targets.map((t) => t.recipient))], true)
  const t = text(mine.bank)
  const rows = targets.flatMap(({ ledger, recipient }) => {
    const pk = recipient === me.uid ? b64(me.boxPk) : latestKey(recipient)?.box_pk
    if (!pk) return []   // pas encore de clés (compte jamais ouvert) : ce sera fait à la prochaine ouverture
    const r = { ledger_id: ledger, owner_id: me.uid, recipient_id: recipient }
    return [{ ...r, pk, box: sealNote(me, pk, shareCtx(r), t), sealed_at: new Date().toISOString() }]
  })
  if (!rows.length) return
  const { error } = await supabase.from('ledger_ibans').upsert(rows)
  if (error) throw error
}

// ---------- Dans des Comptes ----------

export type LedgerIbans = { list: SharedIban[]; sharing: boolean; rows: Row[] }

/** IBAN visibles pour moi dans ces Comptes (les miens aussi si je les affiche) */
export async function loadLedgerIbans(ledger: string): Promise<LedgerIbans> {
  const me = await identityReady()
  if (!me) return { list: [], sharing: false, rows: [] }
  const { data, error } = await supabase.from('ledger_ibans').select('*').eq('ledger_id', ledger)
  if (error) throw error
  const rows = (data ?? []) as Row[]
  const forMe = rows.filter((r) => r.recipient_id === me.uid)
  await fetchKeys([...new Set(forMe.map((r) => r.owner_id))]).catch(() => null)
  const list: SharedIban[] = []
  for (const r of forMe) {
    const n = openNote(me, r.box)
    const bank = n && parse(n.t)
    if (!n || !bank || ibanError(bank.iban)) continue
    const signed = `${shareCtx(r)}|${n.t}`
    const verified = r.owner_id === me.uid
      ? sigOk(n.s, signed, b64(me.signPk))
      : (await fetchKeys([r.owner_id])).get(r.owner_id)?.some((k) => isTrustedKey(r.owner_id, k.sign_pk) && sigOk(n.s, signed, k.sign_pk)) ?? false
    list.push({ ...bank, owner: r.owner_id, verified })
  }
  return { list, sharing: rows.some((r) => r.owner_id === me.uid && r.recipient_id === me.uid), rows: rows.filter((r) => r.owner_id === me.uid) }
}

/** Afficher / masquer mon IBAN dans ces Comptes */
export async function setSharing(ledger: string, people: string[], on: boolean) {
  const me = await identityReady()
  if (!me) throw new Error('Chiffrement pas prêt')
  if (!on) {
    const { error } = await supabase.from('ledger_ibans').delete().eq('ledger_id', ledger).eq('owner_id', me.uid)
    if (error) throw error
    return
  }
  if (mine === undefined) await loadMyBank()
  if (!mine) throw new Error('Ajoute d\'abord ton IBAN dans ton profil.')
  await reseal([...new Set([me.uid, ...people])].map((recipient) => ({ ledger, recipient })))
}

/** Si j'affiche mon IBAN : nouveaux participants, clé changée ou IBAN modifié → on rescelle ; partis → on retire */
export async function syncSharing(ledger: string, people: string[], mineRows: Row[]) {
  const me = await identityReady()
  if (!me || !people.length || !mineRows.some((r) => r.recipient_id === me.uid)) return
  if (mine === undefined) await loadMyBank()
  if (!mine) return
  await fetchKeys(people)
  const want = [...new Set([me.uid, ...people])]
  const stale = want.filter((u) => {
    const r = mineRows.find((x) => x.recipient_id === u)
    const pk = u === me.uid ? b64(me.boxPk) : latestKey(u)?.box_pk
    return pk && (!r || r.pk !== pk || Date.parse(r.sealed_at) < Date.parse(mine!.updated_at))
  })
  const gone = mineRows.filter((r) => !want.includes(r.recipient_id)).map((r) => r.recipient_id)
  if (stale.length) await reseal(stale.map((recipient) => ({ ledger, recipient })))
  if (gone.length) await supabase.from('ledger_ibans').delete().eq('ledger_id', ledger).eq('owner_id', me.uid).in('recipient_id', gone)
}
