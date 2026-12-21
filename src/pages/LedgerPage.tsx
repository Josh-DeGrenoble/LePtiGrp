import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton, goBack, toolBack } from '../components/BackButton'
import { HeaderMenu } from '../components/HeaderMenu'
import { LimitedInput } from '../components/LimitedInput'
import { Sheet } from '../components/Sheet'
import { Avatar } from '../components/Avatar'
import { ask, notify } from '../components/Dialog'
import { ShareTool } from '../components/ShareTool'
import { IconClose, IconTrash, IconUsers } from '../components/Icons'
import { FriendPicker } from '../components/FriendPicker'
import { supabase, errMsg, type Expense, type Ledger, liveChannel } from '../lib/supabase'
import { readCache, writeCache, useOnResume, useOnline } from '../lib/network'
import { dbWrite, flushWrites, tempId } from '../lib/offlineDb'
import { useMe } from '../lib/auth'
import { OfflineBanner, OfflineLocked, offlineRefused } from '../components/OfflineLocked'
import { isShared } from '../lib/tools'
import { cachedTools, euro, useGhosts, usePeople, forgetTool } from '../lib/tools'
import { IbanDetails, MyIbanSwitch, useLedgerIbans } from '../components/LedgerIbans'
import { copyIban } from '../lib/iban'
import { balances, fillShares, occurrences, parts, settle } from '../lib/ledger'

const REPEAT_LABEL = { week: 'chaque semaine', month: 'chaque mois', year: 'chaque année' } as const
type Period = 'all' | 'month' | 'last' | 'year'
const PERIODS: [Period, string][] = [['all', 'Tout'], ['month', 'Ce mois-ci'], ['last', 'Le mois dernier'], ['year', 'Cette année']]
function inPeriod(d: Date, p: Period) {
  const n = new Date()
  if (p === 'all') return true
  if (p === 'year') return d.getFullYear() === n.getFullYear()
  const m = p === 'month' ? n : new Date(n.getFullYear(), n.getMonth() - 1, 1)
  return d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth()
}

/** Des comptes : dépenses, soldes et qui doit combien à qui */
export default function LedgerPage() {
  const { id = '' } = useParams()
  const me = useMe()
  const nav = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from
  const [ledger, setLedger] = useState<Ledger | null>(() => {
    const full = readCache<Ledger | null>(`ledger:${id}`, null)
    if (full) return full
    const c = cachedTools('accounts').find((l) => l.id === id)
    return c ? { ...c, name: c.title } : null
  })
  const backTo = toolBack(from, ledger?.conversation_id)
  const [expenses, setExpenses] = useState<Expense[]>(() => readCache<Expense[]>(`expenses:${id}`, []))
  const [missing, setMissing] = useState(false)
  const online = useOnline()
  // dépense ouverte dans la fenêtre : 'new' pour en ajouter une
  const [editing, setEditing] = useState<Expense | 'new' | null>(null)
  const [filter, setFilter] = useState<{ period: Period; payer: string | null; concerned: string | null }>({ period: 'all', payer: null, concerned: null })
  const [filtering, setFiltering] = useState(false)
  const [editingPeople, setEditingPeople] = useState(false)
  const people = usePeople(ledger)
  const ghosts = useGhosts(people, expenses.flatMap((e) => [e.paid_by, ...e.split]))
  const everyone = [...people, ...ghosts]
  const nameOf = (uid: string) => (uid === me ? 'Moi' : everyone.find((p) => p.id === uid)?.display_name ?? '?')
  // IBAN : seulement dans des Comptes partagés avec d'autres
  const withOthers = people.some((p) => p.id !== me)
  const ibans = useLedgerIbans(id, people.map((p) => p.id).filter((p) => p !== me), withOthers)
  const [copiedFor, setCopiedFor] = useState<string | null>(null)
  const ibanOf = (uid: string) => ibans.list.find((i) => i.owner === uid && i.verified)
  // IBAN déplié sous la ligne d'une personne (bouton « IBAN »)
  const [ibanOpen, setIbanOpen] = useState<string | null>(null)

  const load = async () => {
    await flushWrites()
    const [{ data: l }, { data: ex }] = await Promise.all([
      supabase.from('ledgers').select('*').eq('id', id).maybeSingle(),
      supabase.from('expenses').select('*').eq('ledger_id', id).order('spent_at', { ascending: false }),
    ])
    if (!l) { if (navigator.onLine) setMissing(true); return }
    setLedger(l); writeCache(`ledger:${id}`, l); setExpenses(ex ?? []); writeCache(`expenses:${id}`, ex ?? [])
  }
  useOnResume(load)
  useEffect(() => { writeCache(`expenses:${id}`, expenses) }, [id, expenses])
  useEffect(() => {
    load()
    const ch = liveChannel(`ledger-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses', filter: `ledger_id=eq.${id}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  const remove = async (e: Expense) => {
    if (!(await ask(`Supprimer la dépense « ${e.label} » ?`))) return
    setExpenses((xs) => xs.filter((x) => x.id !== e.id))
    const { error } = await dbWrite({ table: 'expenses', op: 'delete', match: { id: e.id } })
    if (error) { notify(errMsg(error)); load() }
  }
  const destroy = async () => {
    if (!ledger || !(await ask(`Supprimer les comptes « ${ledger.name} » et toutes leurs dépenses ?`))) return
    const { error } = await dbWrite({ table: 'ledgers', op: 'delete', match: { id } })
    if (error) return notify(errMsg(error))
    forgetTool('accounts', id)
    goBack(nav, backTo)
  }

  if (!online && !ledger) return <Screen header={<><BackButton to={backTo} /><h1>Comptes</h1><span className="icon-btn" /></>}><OfflineLocked /></Screen>
  // partagé et sans réseau : lecture seule (soldes et dépenses tels que gardés sur le téléphone)
  const ro = !online && !!ledger && isShared(ledger)
  if (missing) return <Screen header={<><BackButton to={backTo} /><h1>Introuvable</h1><span className="icon-btn" /></>}>
    <p className="empty">Ces comptes n'existent plus ou tu n'y as plus accès.</p>
  </Screen>

  const bal = balances(expenses)
  const transfers = settle(bal)
  const total = expenses.reduce((s, e) => s + Number(e.amount) * occurrences(e).length, 0)
  // filtre de la liste des dépenses (les soldes restent ceux de tout le compte)
  const filtered = filter.period === 'all' && !filter.payer && !filter.concerned
  const shown = expenses.map((e) => ({ e, n: occurrences(e).filter((d) => inPeriod(d, filter.period)).length }))
    .filter(({ e, n }) => n > 0 && (!filter.payer || e.paid_by === filter.payer) && (!filter.concerned || e.split.includes(filter.concerned)))
  const shownTotal = shown.reduce((s, { e, n }) => s + Number(e.amount) * n, 0)
  // moi en premier dans les choix du filtre
  const canEditPeople = !ro && !!ledger && !ledger.conversation_id && ledger.participants.length > 1
  const choices = [...everyone].sort((a, b) => Number(b.id === me) - Number(a.id === me))

  return (
    <Screen header={<><BackButton to={backTo} /><h1>{ledger?.name ?? '…'}</h1><HeaderMenu convId={ledger?.conversation_id ?? undefined} /></>}
      footer={<div className="footer-bar"><button className={`btn primary wide${ro ? ' ro-dim' : ''}`} onClick={() => ro ? offlineRefused() : setEditing('new')} disabled={!people.length}>Ajouter une dépense</button></div>}>
      {ro && <OfflineBanner />}
      <div className="card ledger-hero">
        <small>Total des dépenses</small>
        <b>{euro(total)}</b>
        <span className="muted small">{expenses.length} dépense{expenses.length > 1 ? 's' : ''} · {everyone.length} personne{everyone.length > 1 ? 's' : ''}</span>
        {withOthers && expenses.length > 0 && (() => {
          const v = bal.get(me) ?? 0
          return <span className={`ledger-me${v > 0 ? ' pos' : v < 0 ? ' neg' : ''}`}>
            {v > 0 ? `On te doit ${euro(v / 100)}` : v < 0 ? `Tu dois ${euro(-v / 100)}` : 'Tu es quitte 🎉'}
          </span>
        })()}
      </div>

      <section className="ledger-block fade-bar">
        <h2 className="ledger-block-title">Soldes</h2>
        <div className="ledger-rows">
          {[...everyone].sort((a, b) => Number(b.id === me) - Number(a.id === me)).map((p) => {
            const v = (bal.get(p.id) ?? 0) / 100
            const iban = ibans.list.find((i) => i.owner === p.id)
            const open = ibanOpen === p.id && !!iban
            return (
              <div key={p.id} className={`ledger-row${open ? ' open' : ''}`}>
                <div className="ledger-person">
                  <Avatar name={p.display_name} url={p.avatar_url} size={32} />
                  <span>{nameOf(p.id)}</span>
                  {iban && <button className={`iban-chip${open ? ' on' : ''}`} onClick={() => setIbanOpen(open ? null : p.id)} aria-expanded={open}>IBAN</button>}
                  <b className={`ledger-amount${v > 0 ? ' pos' : v < 0 ? ' neg' : ''}`}>{v > 0 ? '+' : ''}{euro(v)}</b>
                </div>
                {open && <IbanDetails iban={iban} />}
              </div>
            )
          })}
        </div>
        {(withOthers || canEditPeople) && <div className="ledger-block-foot">
          {withOthers && <MyIbanSwitch ledgerId={id} people={people} me={me} ibans={ibans} ro={ro} />}
          {canEditPeople && <button className="ledger-action" onClick={() => online ? setEditingPeople(true) : notify('Pas de réseau : il faut être connecté pour modifier les participants.')}>
            <IconUsers size={18} /><span>Modifier les participants</span>
          </button>}
        </div>}
        {withOthers && <p className="muted small ledger-note">🔒 IBAN chiffrés de bout en bout : seuls les participants les voient.</p>}
      </section>

      <section className="ledger-block fade-bar" style={{ '--bar': '#10b981' } as React.CSSProperties}>
        <h2 className="ledger-block-title">Qui doit combien à qui</h2>
        {transfers.length === 0
          ? <p className="muted small ledger-note">{expenses.length ? 'Tout le monde est quitte 🎉' : 'Ajoute une première dépense.'}</p>
          : <div className="ledger-rows">{transfers.map((t, i) => (
            <div key={i} className={`transfer${t.from === me || t.to === me ? ' mine' : ''}`}>
              <span><b>{nameOf(t.from)}</b> → <b>{nameOf(t.to)}</b></span>
              <b className="transfer-amount">{euro(t.cents / 100)}</b>
              {t.from === me && ibanOf(t.to) && <button className="iban-chip" onClick={async () => {
                await copyIban(ibanOf(t.to)!.iban); setCopiedFor(t.to); setTimeout(() => setCopiedFor(null), 2000)
              }}>{copiedFor === t.to ? 'Copié ✓' : 'Copier IBAN'}</button>}
            </div>
          ))}</div>}
      </section>

      <section className="ledger-block fade-bar" style={{ '--bar': '#8b5cf6' } as React.CSSProperties}>
        <h2 className="ledger-block-title expenses-head">
          <span>Dépenses{expenses.length > 0 && <small>{filtered ? expenses.length : `${shown.length} · ${euro(shownTotal)}`}</small>}</span>
          {expenses.length > 0 && <button className={`link-btn${filtered ? '' : ' on'}`} onClick={() => setFiltering(true)}>{filtered ? 'Filtrer' : 'Filtre actif'}</button>}
        </h2>
        {expenses.length === 0 && <p className="muted small ledger-note">Aucune dépense pour l'instant.</p>}
        {!filtered && shown.length === 0 && <p className="muted small ledger-note">Aucune dépense pour ce filtre.</p>}
        <div className="ledger-rows">
          {shown.map(({ e }) => (
            <div key={e.id} className="expense">
              <button className="expense-main" disabled={ro} onClick={() => setEditing(e)} aria-label={`Modifier la dépense ${e.label}`}>
                <span className="expense-label">{e.label}</span>
                <small>{nameOf(e.paid_by)} {Number(e.amount) < 0 ? 'a reçu' : 'a payé'} · {e.split.length === people.length && people.every((p) => e.split.includes(p.id)) ? 'pour tous' : `pour ${e.split.map(nameOf).join(', ')}`} · {when(e.spent_at ?? e.created_at)}
                  {e.split_mode && ` · ⚖️ ${e.split_mode === 'percent' ? 'en %' : 'montants'}${e.split.includes(me) ? ` (ma part ${euro(Math.abs(parts(e)[e.split.indexOf(me)]) / 100)})` : ''}`}
                  {e.repeat && ` · 🔁 ${REPEAT_LABEL[e.repeat]}${e.repeat_until ? ' (arrêtée)' : ''} · ${occurrences(e).length} fois`}</small>
              </button>
              <b className={Number(e.amount) < 0 ? 'expense-refund' : undefined}>{euro(Number(e.amount))}</b>
              {!ro && <button className="icon-btn" onClick={() => remove(e)} aria-label="Supprimer"><IconClose /></button>}
            </div>
          ))}
        </div>
      </section>

      {!ro && <ShareTool kind="accounts" item={ledger} me={me} onShared={(patch) => setLedger((l) => l && { ...l, ...patch })} />}
      {ledger && !ro && <button className="settings-row danger note-delete" onClick={destroy}><IconTrash /><span>Supprimer les comptes</span></button>}

      <Sheet top open={filtering} onClose={() => setFiltering(false)} title="Filtrer les dépenses">
        <div className="sheet-section">Quand</div>
        <div className="chip-row">{PERIODS.map(([k, l]) => <button key={k} className={`chip quick${filter.period === k ? ' on' : ''}`} onClick={() => setFilter({ ...filter, period: k })}>{l}</button>)}</div>
        <div className="sheet-section">Payé par</div>
        <div className="chip-row">
          <button className={`chip quick${!filter.payer ? ' on' : ''}`} onClick={() => setFilter({ ...filter, payer: null })}>Tout le monde</button>
          {choices.map((p) => <button key={p.id} className={`chip quick${filter.payer === p.id ? ' on' : ''}`} onClick={() => setFilter({ ...filter, payer: p.id })}>{nameOf(p.id)}</button>)}
        </div>
        <div className="sheet-section">Qui est concerné</div>
        <div className="chip-row">
          <button className={`chip quick${!filter.concerned ? ' on' : ''}`} onClick={() => setFilter({ ...filter, concerned: null })}>Tout le monde</button>
          {choices.map((p) => <button key={p.id} className={`chip quick${filter.concerned === p.id ? ' on' : ''}`} onClick={() => setFilter({ ...filter, concerned: p.id })}>{nameOf(p.id)}</button>)}
        </div>
        <div className="inline-form">
          <button className="btn" onClick={() => { setFilter({ period: 'all', payer: null, concerned: null }); setFiltering(false) }}>Effacer</button>
          <button className="btn primary wide" onClick={() => setFiltering(false)}>Voir {shown.length} dépense{shown.length > 1 ? 's' : ''}</button>
        </div>
      </Sheet>

      {editingPeople && ledger && <PeopleSheet ledger={ledger} people={people} me={me} balanceOf={(uid) => bal.get(uid) ?? 0}
        onClose={() => setEditingPeople(false)}
        onLeft={() => { forgetTool('accounts', id); goBack(nav, backTo) }}
        onSaved={(participants) => {
          setLedger((l) => { const n = l && { ...l, participants }; if (n) writeCache(`ledger:${id}`, n); return n })
          writeCache('tools:accounts', cachedTools('accounts').map((t) => t.id === id ? { ...t, participants } : t))
        }} />}
      {editing && <ExpenseSheet expense={editing === 'new' ? null : editing} onClose={() => setEditing(null)} ledgerId={id}
        people={people.map((p) => ({ id: p.id, name: nameOf(p.id) }))} me={me}
        onSaved={(e) => setExpenses((xs) => [e, ...xs.filter((x) => x.id !== e.id)].sort((a, b) => (b.spent_at ?? b.created_at).localeCompare(a.spent_at ?? a.created_at)))} />}
    </Screen>
  )
}

/**
 * Participants de Comptes non liés à une conv : ajouter des amis, retirer quelqu'un dont le solde est à 0.
 * Le serveur (edit_ledger_participants) recalcule le solde et refuse le retrait sinon.
 */
function PeopleSheet({ ledger, people, me, balanceOf, onClose, onSaved, onLeft }: {
  ledger: Ledger; people: { id: string; display_name: string; avatar_url: string | null }[]; me: string
  balanceOf: (uid: string) => number; onClose: () => void; onSaved: (participants: string[]) => void; onLeft: () => void
}) {
  const [removed, setRemoved] = useState<string[]>([])
  const [added, setAdded] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const current = ledger.participants
    .map((uid) => people.find((p) => p.id === uid) ?? { id: uid, display_name: '?', avatar_url: null })
    .sort((a, b) => Number(b.id === me) - Number(a.id === me))
  const changed = removed.length + added.length > 0
  const left = ledger.participants.length - removed.length + added.length

  const save = async () => {
    if (!changed || busy) return
    setBusy(true)
    const { data, error } = await supabase.rpc('edit_ledger_participants', { ledger: ledger.id, add: added, remove: removed })
    setBusy(false)
    if (error) return notify(errMsg(error))
    onSaved((data as string[] | null) ?? ledger.participants.filter((p) => !removed.includes(p)).concat(added))
    onClose()
    notify([added.length && `${added.length} ajouté${added.length > 1 ? 's' : ''}`, removed.length && `${removed.length} retiré${removed.length > 1 ? 's' : ''}`].filter(Boolean).join(' · '))
  }

  // quitter les comptes soi-même : même règle, il faut être quitte (vérifié aussi par le serveur)
  const leave = async () => {
    if (busy || !(await ask(`Quitter les comptes « ${ledger.name} » ? Tu n'y auras plus accès.`))) return
    setBusy(true)
    const { error } = await supabase.rpc('edit_ledger_participants', { ledger: ledger.id, add: [], remove: [me] })
    setBusy(false)
    if (error) return notify(errMsg(error))
    onClose(); onLeft(); notify('Tu as quitté les comptes')
  }

  return (
    <Sheet open onClose={onClose} title="Participants" form tall>
      <div className="list-card">
        {current.map((p) => {
          const b = balanceOf(p.id)
          const out = removed.includes(p.id)
          return (
            <div key={p.id} className={`settings-row ledger-member${out ? ' out' : ''}`}>
              <Avatar name={p.display_name} url={p.avatar_url} size={32} />
              <span className="ledger-member-name"><b>{p.id === me ? 'Moi' : p.display_name}</b>
                <small className="muted">{out ? 'Sera retiré' : b === 0 ? 'Quitte' : `Solde ${b > 0 ? '+' : ''}${euro(b / 100)}`}</small></span>
              {p.id === me && (b === 0
                ? <button className="link-btn danger" onClick={leave} disabled={busy}>Quitter</button>
                : <small className="muted ledger-member-lock">Pas quitte</small>)}
              {p.id !== me && (out
                ? <button className="link-btn" onClick={() => setRemoved((r) => r.filter((x) => x !== p.id))}>Annuler</button>
                : b === 0
                  ? <button className="link-btn danger" onClick={() => setRemoved((r) => [...r, p.id])}>Retirer</button>
                  : <small className="muted ledger-member-lock">Pas quitte</small>)}
            </div>
          )
        })}
      </div>
      <p className="muted small share-hint">On ne peut retirer quelqu'un (ou quitter) que si son solde est à 0.</p>
      <div className="sheet-section">Ajouter des amis</div>
      <FriendPicker selected={added} onChange={setAdded} exclude={ledger.participants} />
      <button className="btn primary wide share-tool-go" disabled={!changed || busy || left < 1} onClick={save}>
        {busy ? 'Enregistrement…' : changed ? 'Enregistrer' : 'Aucun changement'}
      </button>
    </Sheet>
  )
}

const when = (iso: string) => new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
// valeur d'un champ datetime-local à l'heure locale
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16)

/** Ajout ou modification d'une dépense */
export function ExpenseSheet({ expense, onClose, ledgerId, people, me, onSaved, defaultLabel = '' }: {
  expense: Expense | null; onClose: () => void; ledgerId: string; people: { id: string; name: string }[]; me: string; onSaved: (e: Expense) => void
  defaultLabel?: string
}) {
  const [label, setLabel] = useState(expense?.label ?? defaultLabel)
  // remboursement = montant négatif en base (argent reçu, à partager) ; le champ reste positif
  const [refund, setRefund] = useState(!!expense && Number(expense.amount) < 0)
  const sign = refund ? -1 : 1
  const [amount, setAmount] = useState(expense ? String(Math.abs(Number(expense.amount))).replace('.', ',') : '')
  const [paidBy, setPaidBy] = useState(expense?.paid_by ?? me)
  const [split, setSplit] = useState<string[] | null>(expense?.split ?? null)  // null = tout le monde
  const [at, setAt] = useState(() => localInput(expense ? new Date(expense.spent_at ?? expense.created_at) : new Date()))
  const [repeat, setRepeat] = useState<Expense['repeat']>(expense?.repeat ?? null)
  const forWhom = split ?? people.map((p) => p.id)
  const value = Number(amount.replace(',', '.'))
  const cents = Math.round(value * 100) || 0
  // répartition : parts égales, un montant ou un % par personne (cases vides = se partagent le reste)
  const [mode, setMode] = useState<'equal' | 'amount' | 'percent'>(expense?.split_mode ?? 'equal')
  const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(
    expense?.split_mode && expense.shares ? expense.split.map((id, i) => [id, String(Math.abs(Number(expense.shares![i]))).replace('.', ',')]) : []))
  const num = (t?: string) => (t && t.trim() !== '' && !isNaN(Number(t.replace(',', '.'))) ? Number(t.replace(',', '.')) : null)
  const typedOf = forWhom.map((id) => num(typed[id]))
  const filled = mode === 'equal' ? null : fillShares(mode, cents, typedOf)
  const target = mode === 'amount' ? cents : 10000
  const usedTyped = typedOf.reduce<number>((s2, v) => s2 + Math.round((v ?? 0) * 100), 0)
  const valid = !!label.trim() && value > 0 && forWhom.length > 0 && !!at && (mode === 'equal' || !!filled)
  const preview = filled && mode !== 'equal' ? parts({ amount: value, split: forWhom, split_mode: mode, shares: filled }) : null

  const toggle = (id: string) => setSplit(forWhom.includes(id) ? forWhom.filter((x) => x !== id) : [...forWhom, id])
  const save = async () => {
    const fields = { label: label.trim(), amount: sign * Math.round(value * 100) / 100, paid_by: paidBy, split: forWhom, spent_at: new Date(at).toISOString(),
      // envoyé seulement si utilisé (l'appli marche encore si expense_shares.sql n'est pas lancé)
      ...((mode !== 'equal' || expense?.split_mode) && { split_mode: mode === 'equal' ? null : mode, shares: mode === 'equal' ? null : mode === 'amount' ? filled!.map((v) => sign * v) : filled }),
      ...((repeat || expense?.repeat) && { repeat: repeat ?? null, repeat_until: repeat ? expense?.repeat_until ?? null : null }) }
    const temp = tempId()
    const { data, error } = expense
      ? await dbWrite({ table: 'expenses', op: 'update', values: fields, match: { id: expense.id } })
      : await dbWrite({ table: 'expenses', op: 'insert', values: { ledger_id: ledgerId, ...fields }, temp })
    if (error) return notify(errMsg(error))
    // hors ligne : on affiche tout de suite la version locale
    onSaved((expense ? { ...expense, ...fields } : data ?? { id: temp, ledger_id: ledgerId, created_at: new Date().toISOString(), ...fields }) as Expense); onClose()
  }

  return (
    <Sheet open onClose={onClose} title={expense ? (refund ? 'Modifier le remboursement' : 'Modifier la dépense') : (refund ? 'Nouveau remboursement' : 'Nouvelle dépense')} form autoFocus={!expense}>
      <div className="segmented expense-kind" role="group" aria-label="Type">
        <button className={refund ? '' : 'on'} onClick={() => setRefund(false)}>Dépense</button>
        <button className={refund ? 'on' : ''} onClick={() => setRefund(true)}>Remboursement</button>
      </div>
      {refund && <p className="muted small expense-kind-hint">De l'argent reçu (ex. : régularisation du gaz) : il est déduit et partagé entre les personnes choisies.</p>}
      <div className="inline-form">
        <LimitedInput max={60} placeholder={refund ? 'Quoi ? (ex. : Remboursement gaz)' : 'Quoi ? (ex. : Courses)'} value={label} onChange={(e) => setLabel(e.target.value)} />
        <input className="amount-input" inputMode="decimal" placeholder="0,00 €" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} aria-label="Montant" />
      </div>
      <div className="inline-form">
        <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} aria-label="Date et heure" />
        <select className="repeat-select" value={repeat ?? ''} onChange={(e) => setRepeat((e.target.value || null) as Expense['repeat'])} aria-label="Récurrence">
          <option value="">Une fois</option><option value="week">Par semaine</option><option value="month">Par mois</option><option value="year">Par an</option>
        </select>
      </div>
      {expense?.repeat && !expense.repeat_until && <button className="link-btn" onClick={async () => {
        const repeat_until = new Date().toISOString()
        const { error } = await dbWrite({ table: 'expenses', op: 'update', values: { repeat_until }, match: { id: expense.id } })
        if (error) return notify(errMsg(error))
        onSaved({ ...expense, repeat_until }); onClose()
      }}>Arrêter la récurrence (garder ce qui a déjà eu lieu)</button>}
      <div className="sheet-section">{refund ? 'Reçu par' : 'Payé par'}</div>
      <div className="chip-row">
        {people.map((p) => <button key={p.id} className={`chip quick${paidBy === p.id ? ' on' : ''}`} onClick={() => setPaidBy(p.id)}>{p.name}</button>)}
      </div>
      <div className="sheet-section split-head">
        <span>Pour qui {mode === 'equal' && value > 0 && forWhom.length > 0 && <span className="muted">· {euro(value / forWhom.length)} chacun</span>}</span>
        <div className="segmented" role="group" aria-label="Répartition">
          {([['equal', 'Égal'], ['amount', '€'], ['percent', '%']] as const).map(([k, l]) =>
            <button key={k} className={mode === k ? 'on' : ''} onClick={() => { setMode(k); setTyped({}) }}>{l}</button>)}
        </div>
      </div>
      <div className="chip-row">
        <button className={`chip quick all${forWhom.length === people.length ? ' on' : ''}`}
          onClick={() => setSplit(forWhom.length === people.length ? [] : people.map((p) => p.id))}>Tous</button>
        {people.map((p) => <button key={p.id} className={`chip quick${forWhom.includes(p.id) ? ' on' : ''}`} onClick={() => toggle(p.id)}>{p.name}</button>)}
      </div>
      {mode !== 'equal' && forWhom.length > 0 && <div className="split-rows">
        {forWhom.map((id, i) => {
          const auto = filled && typedOf[i] == null ? filled[i] : null
          const eur = filled && value > 0 ? preview![i] / 100 : null
          return (
            <label key={id} className="split-row">
              <span className="split-name">{people.find((p) => p.id === id)?.name ?? '?'}
                {mode === 'percent' && eur != null && <small className="muted">{euro(eur)}</small>}</span>
              <input inputMode="decimal" className="split-input" value={typed[id] ?? ''} aria-label={`Part de ${people.find((p) => p.id === id)?.name ?? '?'}`}
                placeholder={auto != null ? String(auto).replace('.', ',') : '0'}
                onChange={(ev) => setTyped((t) => ({ ...t, [id]: ev.target.value.replace(/[^\d.,]/g, '') }))} />
              <span className="split-unit">{mode === 'amount' ? '€' : '%'}</span>
            </label>
          )
        })}
        <p className={`small split-total${filled ? ' muted' : ' danger'}`}>
          {filled ? 'Les cases vides se partagent le reste.'
            : usedTyped > target ? `Dépasse de ${mode === 'amount' ? euro((usedTyped - target) / 100) : `${((usedTyped - target) / 100).toLocaleString('fr-FR')} %`}`
            : `Il reste ${mode === 'amount' ? euro((target - usedTyped) / 100) : `${((target - usedTyped) / 100).toLocaleString('fr-FR')} %`} à répartir`}
        </p>
      </div>}
      <button className="btn primary wide" disabled={!valid} onClick={save}>{expense ? 'Enregistrer' : 'Ajouter'}</button>
    </Sheet>
  )
}
