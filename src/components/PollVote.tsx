import { useEffect, useRef, useState } from 'react'
import { supabase, errMsg, liveChannel, type Poll } from '../lib/supabase'
import { readCache, writeCache } from '../lib/network'
import { dbWrite, flushWrites } from '../lib/offlineDb'
import { answerLabel, averageLabel, closeNow, fmtCloseDate, rankVotes, voteModeLabel } from '../lib/polls'
import { ask, notify } from './Dialog'
import { IconCheck, IconPencil } from './Icons'

const MAX = 5

/** Ce pour quoi on vote : une réponse écrite (author + n) ou un choix (option) */
export type VoteItem = { id: { author: string; n: number } | { option: number }; label: string; by: string }
type Row = { poll_id: string; voter: string; author?: string; n?: number; option?: number; value?: number | null }
const keyOf = (r: { author?: string; n?: number; option?: number }) => (r.option !== undefined ? String(r.option) : `${r.author}:${r.n}`)

/**
 * Vote sur des réponses : votes simples (votes_per_person chacun), note de 1 à 10 ou pourcentage pour chacune (vote_mode).
 * Texte : après la clôture des réponses (option « Voter ensuite »), jusqu'à vote_closes_at.
 * Choix : directement, jusqu'à closes_at (notes seulement ; les choix à cocher restent dans PollCard).
 */
export function PollVote({ poll, items, head, compact, version, me, nameOf }: {
  poll: Poll; items: VoteItem[]; head: string; compact?: boolean; version: number; me: string; nameOf: (uid: string) => string
}) {
  const text = poll.kind === 'text'
  const table = text ? 'poll_answer_votes' : 'poll_choice_votes'
  const cacheKey = `${text ? 'avotes' : 'cvotes'}:${poll.id}`
  const mode = poll.vote_mode ?? 'votes'
  const rating = mode !== 'votes'
  const [votes, setVotes] = useState<Row[]>(() => readCache<Row[]>(cacheKey, []))
  const [reload, setReload] = useState(0)
  const [unlocked, setUnlocked] = useState(false)
  const [open, setOpen] = useState(false)

  // Pas de rechargement en plein clic : les échos temps réel attendent 1,2 s après mon dernier vote
  const lastLocal = useRef(0)
  useEffect(() => {
    let t = 0
    const soon = () => { clearTimeout(t); t = window.setTimeout(load, Math.max(300, lastLocal.current + 1200 - Date.now())) }
    const load = async () => {
      const started = Date.now()
      await flushWrites()
      const { data } = await supabase.from(table).select('*').eq('poll_id', poll.id)
      if (lastLocal.current > started) return soon()  // réponse dépassée par mes clics
      if (data) { setVotes(data); writeCache(cacheKey, data) }
    }
    load()
    const ch = liveChannel(`pollvote-${poll.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table, filter: `poll_id=eq.${poll.id}` }, soon)
      .subscribe()
    return () => { clearTimeout(t); supabase.removeChannel(ch) }
  }, [poll.id, table, cacheKey, version, reload])

  const closesAt = text ? poll.vote_closes_at : poll.closes_at
  const closed = !!closesAt && Date.parse(closesAt) <= Date.now()
  const voters = new Set(votes.map((v) => v.voter)).size
  const locked = !!compact && !unlocked
  const canVote = !closed && !locked
  const perPerson = poll.votes_per_person ?? 1
  const mine = votes.filter((v) => v.voter === me)
  const left = rating ? items.filter((it) => !mine.some((v) => keyOf(v) === keyOf(it.id))).length : perPerson - mine.length

  /** Enregistre mon vote (value = la note, null = vote simple), ou le retire */
  const save = async (it: VoteItem, value: number | null, remove = false) => {
    if (!canVote) return
    lastLocal.current = Date.now()
    setVotes((vs) => {
      const next: Row[] = vs.filter((v) => !(v.voter === me && keyOf(v) === keyOf(it.id)))
      if (!remove) next.push({ poll_id: poll.id, voter: me, ...it.id, value })
      writeCache(cacheKey, next)
      return next
    })
    const { error } = remove
      ? await dbWrite({ table, op: 'delete', match: { poll_id: poll.id, voter: me, ...it.id } })
      : rating
        ? await dbWrite({ table, op: 'upsert', onConflict: text ? 'poll_id,voter,author,n' : 'poll_id,voter,option', values: { poll_id: poll.id, voter: me, ...it.id, value } })
        : await dbWrite({ table, op: 'insert', values: { poll_id: poll.id, ...it.id } })
    if (error) { notify(errMsg(error)); setReload((r) => r + 1) }
  }
  const toggle = (it: VoteItem, had: boolean) => {
    if (!canVote) return
    if (!had && left <= 0) return notify(perPerson > 1 ? `Tu as déjà utilisé tes ${perPerson} votes : retire-en un d'abord.` : 'Tu as déjà voté : retire ton vote d\'abord.')
    save(it, null, had)
    if (compact && !had && left === 1) setUnlocked(false)  // dernier vote utilisé : on referme
  }

  // Pendant le vote, ordre fixe (rien ne bouge sous le doigt) ; vote clôturé : les mieux classées d'abord
  const rows = items.map((it) => ({ it, votes: votes.filter((v) => keyOf(v) === keyOf(it.id)) }))
  const ranked = closed ? rankVotes(rows, rating) : rows
  const shown = compact && !open ? ranked.slice(0, MAX) : ranked
  const hidden = ranked.length - MAX
  const maxVotes = Math.max(1, ...rows.map((r) => r.votes.length))

  return (
    <div className={`poll${compact ? ' compact' : ''}`} onClick={(e) => e.stopPropagation()}>
      {!compact && <div className="poll-question">{poll.question}</div>}
      <div className="poll-meta">{head}{!text && ` · ${voters} votant${voters > 1 ? 's' : ''}`}
        {!text ? closed ? <b className="poll-closed"> · 🔒 Clôturé</b> : closesAt && <span> · clôture {fmtCloseDate(closesAt)}</span>
          : closed ? <b className="poll-closed"> · 🔒 Vote clôturé</b>
          : <b> · 🗳️ Vote en cours{rating ? ` (${voteModeLabel(poll)})` : ''}{closesAt ? ` jusqu'au ${fmtCloseDate(closesAt)}` : ''}</b>}
        {compact && !closed && <button className="poll-edit" onClick={() => { setOpen(!unlocked); setUnlocked(!unlocked) }}>
          {unlocked ? <><IconCheck size={13} /> Terminer</> : <><IconPencil size={13} /> {mine.length ? 'Modifier' : 'Voter'}</>}</button>}</div>

      {canVote && items.length > 0 && <p className="poll-left">{rating
        ? left > 0 ? `Il te reste ${left} réponse${left > 1 ? 's' : ''} à noter` : 'Tu as tout noté · tu peux encore changer'
        : left > 0 ? `Il te reste ${left} vote${left > 1 ? 's' : ''} sur ${perPerson}` : 'Tous tes votes sont utilisés · touche un vote pour le retirer'}</p>}

      {shown.map(({ it, votes: vs }) => {
        const my = vs.find((v) => v.voter === me)
        if (mode === 'votes') return (
          <button key={keyOf(it.id)} className={`poll-option${my ? ' on' : ''}${canVote ? '' : ' closed'}`} aria-disabled={!canVote} onClick={() => toggle(it, !!my)}>
            <span className="poll-bar" style={{ width: `${(vs.length / maxVotes) * 100}%` }} />
            <span className="poll-label"><span className="poll-check" />{it.label}</span>
            <span className="poll-count">{vs.length}</span>
            <small className="poll-who">{[it.by, vs.map((v) => nameOf(v.voter)).join(', ')].filter(Boolean).join(' · ')}</small>
          </button>
        )
        const avg = vs.length ? vs.reduce((s, v) => s + (v.value ?? 0), 0) / vs.length : 0
        const who = [...vs].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).map((v) => `${nameOf(v.voter)} ${mode === 'scale' ? v.value : answerLabel(mode, v.value ?? 0)}`)
        return (
          <div key={keyOf(it.id)} className={`poll-option closed${my ? ' on' : ''}`}>
            <span className="poll-bar" style={{ width: `${mode === 'scale' ? avg * 10 : avg}%` }} />
            <span className="poll-label">{it.label}</span>
            <span className="poll-count">{vs.length ? averageLabel(mode, avg) : '–'}</span>
            <small className="poll-who">{[it.by, who.join(', ')].filter(Boolean).join(' · ')}</small>
            {canVote && (mode === 'scale'
              ? <div className="poll-scale poll-rate" role="group" aria-label={`Ta note pour ${it.label}`}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  // retoucher sa note = la retirer
                  <button key={n} className={my?.value === n ? 'on' : ''} aria-pressed={my?.value === n} onClick={() => save(it, n, my?.value === n)}>{n}</button>
                ))}
              </div>
              : <PercentRate label={it.label} value={my?.value ?? null} onSave={(v) => save(it, v)} onRemove={() => save(it, null, true)} />)}
          </div>
        )
      })}
      {items.length === 0 && <p className="muted small poll-none">Pas de réponse à départager.</p>}
      {compact && !open && hidden > 0 && <button className="poll-more" onClick={() => setOpen(true)}>
        +{hidden} autre{hidden > 1 ? 's' : ''} réponse{hidden > 1 ? 's' : ''}</button>}
    </div>
  )
}

/** Curseur 0-100 % : enregistré quand on le lâche (pas à chaque cran) */
function PercentRate({ label, value, onSave, onRemove }: { label: string; value: number | null; onSave: (v: number) => void; onRemove: () => void }) {
  const [draft, setDraft] = useState<number | null>(null)
  const latest = useRef<number | null>(null)
  useEffect(() => { setDraft(null); latest.current = null }, [value])
  const shown = draft ?? value
  const commit = (v: number) => { if (v !== value) onSave(v) }
  return (
    <div className="poll-percent poll-rate">
      <input type="range" min={0} max={100} step={5} value={shown ?? 50} className={shown === null ? 'unset' : ''} aria-label={`Ton pourcentage pour ${label}`}
        onChange={(e) => { latest.current = Number(e.target.value); setDraft(latest.current) }}
        onClick={(e) => commit(Number(e.currentTarget.value))}
        onPointerUp={() => latest.current !== null && commit(latest.current)}
        onKeyUp={() => latest.current !== null && commit(latest.current)}
        onBlur={() => latest.current !== null && commit(latest.current)} />
      <b>{shown === null ? '– %' : `${shown} %`}</b>
      {value !== null && <button className="link-btn" onClick={onRemove}>Retirer</button>}
    </div>
  )
}

/** Avant la clôture : annonce du vote à venir, et bouton du créateur pour y passer (le serveur vérifie le droit) */
export function VotePhase({ poll, me, ready, onChanged }: { poll: Poll; me: string; ready: boolean; onChanged?: () => void }) {
  const start = async () => {
    if (!(await ask('Clôturer les réponses et passer au vote ?'))) return
    const { error } = await supabase.rpc('close_poll', { p: poll.id, at_: closeNow() })
    if (error) return notify(errMsg(error))
    onChanged?.()
  }
  return (
    <div className="poll-phase">
      <span>🗳️ Le vote sur les réponses ({voteModeLabel(poll)}) commence à la clôture{poll.closes_at ? ` (${fmtCloseDate(poll.closes_at)})` : ''}.</span>
      {poll.owner_id === me && ready && <button className="btn primary small" onClick={start}>Clôturer les réponses et passer au vote</button>}
    </div>
  )
}
