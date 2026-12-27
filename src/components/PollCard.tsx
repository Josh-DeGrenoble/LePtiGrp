import { useEffect, useRef, useState } from 'react'
import { supabase, errMsg, type Poll, type Vote, liveChannel } from '../lib/supabase'
import { readCache, writeCache } from '../lib/network'
import { dbWrite, flushWrites } from '../lib/offlineDb'
import { useMe } from '../lib/auth'
import { usePeople } from '../lib/tools'
import { notify } from './Dialog'
import { IconCheck, IconPencil } from './Icons'
import { PollAnswers } from './PollAnswers'
import { PollVote } from './PollVote'
import { isDatePoll, isRatedChoice, notePoll, voteLimit, voteModeLabel } from '../lib/polls'
import { PollDates } from './PollDates'

const MAX = 5

/** Sondage votable (page Sondage et message dans le chat), résultats en direct */
export function PollCard({ pollId, compact, version = 0 }: { pollId: string; compact?: boolean; version?: number }) {
  const me = useMe()
  const [poll, setPoll] = useState<Poll | null>(() => readCache<Poll | null>(`poll:${pollId}`, null))
  const [votes, setVotes] = useState<Vote[]>(() => readCache<Vote[]>(`votes:${pollId}`, []))
  const people = usePeople(poll)
  const nameOf = (uid: string) => (uid === me ? 'moi' : people.find((p) => p.id === uid)?.display_name ?? '?')

  const [reload, setReload] = useState(0)
  // Dans le chat, le sondage est verrouillé, même avant le 1er vote (pas de vote en touchant sans le vouloir en faisant défiler) :
  // bouton « Voter » / « Modifier » pour l'ouvrir, « Terminer » pour reverrouiller. Page Sondage : toujours ouvert.
  const [unlocked, setUnlocked] = useState(false)
  // Dans le chat, seuls les 5 premiers choix s'affichent ; « +N autres » ou « Modifier » déplient le reste
  const [open, setOpen] = useState(false)
  // Dernier vote fait ici : pas de rechargement en plein clic (une coche rapide reviendrait en arrière
  // une fraction de seconde) ; les échos temps réel attendent 1,2 s après ma dernière coche
  const lastLocal = useRef(0)
  useEffect(() => {
    let t = 0
    const load = async () => {
      const started = Date.now()
      await flushWrites()  // mes votes hors ligne d'abord, sinon ils disparaîtraient à l'affichage
      const [{ data: p }, { data: v }] = await Promise.all([
        supabase.from('polls').select('*').eq('id', pollId).maybeSingle(),
        supabase.from('poll_votes').select('*').eq('poll_id', pollId),
      ])
      if (p) { setPoll(p); writeCache(`poll:${pollId}`, p); notePoll(p) }
      // j'ai voté pendant le chargement : la réponse est déjà dépassée, on recharge plus tard
      if (lastLocal.current > started) return soon()
      if (v) { setVotes(v); writeCache(`votes:${pollId}`, v) }
    }
    const soon = () => { clearTimeout(t); t = window.setTimeout(load, Math.max(300, lastLocal.current + 1200 - Date.now())) }
    load()
    const ch = liveChannel(`poll-${pollId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'poll_votes', filter: `poll_id=eq.${pollId}` }, soon)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'polls', filter: `id=eq.${pollId}` }, soon)
      .subscribe()
    return () => { clearTimeout(t); supabase.removeChannel(ch) }
  }, [pollId, version, reload])

  if (!poll) return <div className="poll muted small">Sondage indisponible</div>
  // étoiles, note, %, nombre, texte : une réponse par personne
  if (poll.kind && poll.kind !== 'choice') return <PollAnswers poll={poll} compact={compact} version={version} onChanged={() => setReload((n) => n + 1)} />

  const closed = !!poll.closes_at && Date.parse(poll.closes_at) <= Date.now()
  const closesLabel = poll.closes_at && new Date(poll.closes_at).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const mine = votes.filter((v) => v.user_id === me).map((v) => v.option)
  const voters = new Set(votes.map((v) => v.user_id)).size
  // sondage de dates : on vote depuis le menu d'une date (geste voulu), pas besoin de déverrouiller
  const dates = isDatePoll(poll)
  const limit = voteLimit(poll)
  const left = limit && limit - mine.length
  const count = (i: number) => votes.filter((v) => v.option === i).length
  const locked = !!compact && !closed && !unlocked
  // choix à noter (/10 ou %) : on vote directement avec des notes au lieu de cocher
  if (isRatedChoice(poll)) return <PollVote poll={poll} compact={compact} version={version} me={me} nameOf={nameOf} head={`☑️ Choix · ${voteModeLabel(poll)}`}
    items={poll.options.map((label, i) => ({ id: { option: i }, label, by: '' }))} />
  const vote = async (option: number) => {
    if (closed) return notify('Ce sondage est clôturé.')
    if (locked && !dates) return
    if (left !== null && left <= 0 && !mine.includes(option)) return notify(`Tu as déjà utilisé tes ${limit} votes : retire-en un d'abord.`)
    // choix unique dans le chat : un vote fait = verrouillé de nouveau
    lastLocal.current = Date.now()
    if (compact && !poll.multiple) setUnlocked(false)
    const had = mine.includes(option)
    if (compact && !had && left === 1) setUnlocked(false)  // dernier vote utilisé : on referme
    // choix unique : voter ailleurs remplace mon vote
    const drop = had ? [option] : poll.multiple ? [] : mine
    setVotes((vs) => {
      const n = [...vs.filter((v) => !(v.user_id === me && drop.includes(v.option))), ...(had ? [] : [{ poll_id: pollId, user_id: me, option }])]
      writeCache(`votes:${pollId}`, n); return n
    })
    // mes votes = mes lignes à moi : sans réseau, ils partent au retour du réseau (dans l'ordre)
    let error: { message: string } | null = null
    for (const o of drop) error ??= (await dbWrite({ table: 'poll_votes', op: 'delete', match: { poll_id: pollId, user_id: me, option: o } })).error
    if (!had) error ??= (await dbWrite({ table: 'poll_votes', op: 'insert', values: { poll_id: pollId, option } })).error
    // refus (sondage clôturé entre-temps…) : on remet les vrais votes
    if (error) { notify(errMsg(error)); setReload((n) => n + 1) }
  }

  return (
    <div className={`poll${compact ? ' compact' : ''}`} onClick={(e) => e.stopPropagation()}>
      {!compact && <div className="poll-question">{poll.question}</div>}
      <div className="poll-meta">{limit ? `${limit} votes max par personne` : poll.multiple ? 'Plusieurs réponses possibles' : 'Une seule réponse'} · {voters} votant{voters > 1 ? 's' : ''}
        {closed ? <b className="poll-closed"> · 🔒 Clôturé</b> : closesLabel && <span> · clôture {closesLabel}</span>}
        {(compact || dates) && !closed && <button className="poll-edit" onClick={() => { setOpen(!unlocked); setUnlocked(!unlocked) }}>
          {unlocked ? <><IconCheck size={13} /> Terminer</> : <><IconPencil size={13} /> {mine.length ? 'Modifier' : 'Voter'}</>}</button>}</div>
      {left !== null && !closed && !locked && <p className="poll-left">{left > 0 ? `Il te reste ${left} vote${left > 1 ? 's' : ''} sur ${limit}` : 'Tous tes votes sont utilisés · touche un vote pour le retirer'}</p>}
      {dates ? <>
        <PollDates poll={poll} count={count} mine={mine} disabled={closed} editing={unlocked && !closed} onVote={vote} people={people} me={me}
          who={(i) => votes.filter((v) => v.option === i).map((v) => v.user_id)} />
      </> : <>
      {(compact && !open ? poll.options.slice(0, MAX) : poll.options).map((o, i) => {
        const who = votes.filter((v) => v.option === i).map((v) => v.user_id)
        const pct = voters ? Math.round((who.length / voters) * 100) : 0
        return (
          <button key={i} className={`poll-option${mine.includes(i) ? ' on' : ''}${closed || locked ? ' closed' : ''}`} aria-disabled={closed || locked} onClick={() => vote(i)}>
            <span className="poll-bar" style={{ width: `${pct}%` }} />
            <span className="poll-label"><span className="poll-check" />{o}</span>
            <span className="poll-count">{who.length}</span>
            {who.length > 0 && <small className="poll-who">{who.map(nameOf).join(', ')}</small>}
          </button>
        )
      })}
      {compact && !open && poll.options.length > MAX && <button className="poll-more" onClick={() => setOpen(true)}>
        +{poll.options.length - MAX} autre{poll.options.length - MAX > 1 ? 's' : ''} choix</button>}
      </>}
    </div>
  )
}
