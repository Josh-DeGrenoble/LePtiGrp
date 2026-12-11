import { useEffect, useRef, useState } from 'react'
import { supabase, errMsg, type Answer, type AnswerVote, type Poll, type PollKind, liveChannel } from '../lib/supabase'
import { readCache, writeCache } from '../lib/network'
import { dbWrite, flushWrites } from '../lib/offlineDb'
import { useMe } from '../lib/auth'
import { usePeople } from '../lib/tools'
import { POLL_TYPES, answerLabel, averageLabel, closeNow, fmtNum } from '../lib/polls'
import { ask, notify } from './Dialog'
import { IconCheck, IconClose, IconPencil } from './Icons'

const MAX = 5
const keyOf = (a: Answer) => `${a.user_id}:${a.n}`
const fmtDate = (d: string) => new Date(d).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/**
 * Sondage à réponse libre (étoiles, note /10, %, nombre, texte) : poll_answers.
 * Texte : plusieurs réponses par personne si `multiple` ; option `vote_after` = une fois les réponses clôturées,
 * chacun vote pour les réponses données (votes_per_person votes, poll_answer_votes) jusqu'à vote_closes_at.
 * Même verrouillage que les choix dans le chat : « Répondre » / « Modifier » pour ouvrir, « Terminer » pour refermer.
 */
export function PollAnswers({ poll, compact, version = 0, onChanged }: { poll: Poll; compact?: boolean; version?: number; onChanged?: () => void }) {
  const me = useMe()
  const kind = (poll.kind ?? 'choice') as Exclude<PollKind, 'choice'>
  const [answers, setAnswers] = useState<Answer[]>(() => readCache<Answer[]>(`answers:${poll.id}`, []))
  const [avotes, setAvotes] = useState<AnswerVote[]>(() => readCache<AnswerVote[]>(`avotes:${poll.id}`, []))
  const people = usePeople(poll)
  const nameOf = (uid: string) => (uid === me ? 'moi' : people.find((p) => p.id === uid)?.display_name ?? '?')
  const [reload, setReload] = useState(0)
  const [unlocked, setUnlocked] = useState(false)
  const [open, setOpen] = useState(false)
  const multi = kind === 'text' && poll.multiple
  const mineAll = answers.filter((a) => a.user_id === me)
  const mine = mineAll[0]
  // brouillon : curseur %, nombre, texte (les étoiles et notes partent d'un appui ; plusieurs réponses : champ vide pour en ajouter)
  const [draft, setDraft] = useState<string>('')
  useEffect(() => {
    setDraft(mine && !multi ? (kind === 'text' ? mine.body ?? '' : String(mine.value ?? '')) : kind === 'percent' ? '50' : '')
  }, [mine?.value, mine?.body]) // eslint-disable-line react-hooks/exhaustive-deps

  // Pas de rechargement en plein clic : les échos temps réel attendent 1,2 s après ma dernière réponse / mon dernier vote
  const lastLocal = useRef(0)
  useEffect(() => {
    let t = 0
    const soon = () => { clearTimeout(t); t = window.setTimeout(load, Math.max(300, lastLocal.current + 1200 - Date.now())) }
    const load = async () => {
      const started = Date.now()
      await flushWrites()
      const [{ data }, { data: v }] = await Promise.all([
        supabase.from('poll_answers').select('*').eq('poll_id', poll.id),
        poll.vote_after ? supabase.from('poll_answer_votes').select('*').eq('poll_id', poll.id) : Promise.resolve({ data: null }),
      ])
      if (lastLocal.current > started) return soon()  // réponse dépassée par mes clics
      if (data) { setAnswers(data); writeCache(`answers:${poll.id}`, data) }
      if (v) { setAvotes(v); writeCache(`avotes:${poll.id}`, v) }
    }
    load()
    let ch = liveChannel(`answers-${poll.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'poll_answers', filter: `poll_id=eq.${poll.id}` }, soon)
    if (poll.vote_after) ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: 'poll_answer_votes', filter: `poll_id=eq.${poll.id}` }, soon)
    ch.subscribe()
    return () => { clearTimeout(t); supabase.removeChannel(ch) }
  }, [poll.id, poll.vote_after, version, reload])

  const now = Date.now()
  const closed = !!poll.closes_at && Date.parse(poll.closes_at) <= now
  const voteMode = kind === 'text' && !!poll.vote_after && closed
  const voteClosed = voteMode && !!poll.vote_closes_at && Date.parse(poll.vote_closes_at) <= now
  const voting = voteMode && !voteClosed
  const perPerson = poll.votes_per_person ?? 1
  const myVotes = avotes.filter((v) => v.voter === me)
  const left = perPerson - myVotes.length
  const locked = !!compact && !unlocked && (voting || !closed)
  const canAnswer = !closed && !locked

  const set = (next: Answer[]) => { lastLocal.current = Date.now(); setAnswers(next); writeCache(`answers:${poll.id}`, next) }
  const submit = async (value: number | null, body: string | null, n = 0) => {
    if (closed) return notify('Ce sondage est clôturé.')
    if (compact && !multi) setUnlocked(false)
    set([...answers.filter((a) => !(a.user_id === me && a.n === n)), { poll_id: poll.id, user_id: me, n, value, body }])
    const { error } = await dbWrite({ table: 'poll_answers', op: 'upsert', onConflict: 'poll_id,user_id,n', values: { poll_id: poll.id, user_id: me, n, value, body } })
    if (error) { notify(errMsg(error)); setReload((r) => r + 1) }
  }
  const remove = async (n = 0) => {
    set(answers.filter((a) => !(a.user_id === me && a.n === n)))
    const { error } = await dbWrite({ table: 'poll_answers', op: 'delete', match: { poll_id: poll.id, user_id: me, n } })
    if (error) { notify(errMsg(error)); setReload((r) => r + 1) }
  }
  const sendDraft = () => {
    if (kind === 'text') {
      const b = draft.trim()
      if (!b) return notify('Écris ta réponse.')
      if (!multi) return submit(null, b)
      // nouvelle réponse : 1er numéro libre (20 max)
      const used = new Set(mineAll.map((a) => a.n))
      const n = Array.from({ length: 20 }, (_, i) => i).find((i) => !used.has(i))
      if (n === undefined) return notify('20 réponses maximum.')
      setDraft('')
      return submit(null, b, n)
    }
    const v = Number(draft.replace(',', '.').replace(/\s/g, ''))
    if (draft.trim() === '' || !Number.isFinite(v)) return notify('Donne un nombre.')
    submit(kind === 'percent' ? Math.round(v) : v, null)
  }
  const toggleVote = async (a: Answer) => {
    if (!voting || locked) return
    const had = myVotes.some((v) => v.author === a.user_id && v.n === a.n)
    if (!had && left <= 0) return notify(perPerson > 1 ? `Tu as déjà utilisé tes ${perPerson} votes : retire-en un d'abord.` : 'Tu as déjà voté : retire ton vote d\'abord.')
    const next = had ? avotes.filter((v) => !(v.voter === me && v.author === a.user_id && v.n === a.n))
      : [...avotes, { poll_id: poll.id, voter: me, author: a.user_id, n: a.n }]
    lastLocal.current = Date.now()
    setAvotes(next); writeCache(`avotes:${poll.id}`, next)
    if (compact && !had && left === 1) setUnlocked(false)  // dernier vote utilisé : on referme
    const { error } = had
      ? await dbWrite({ table: 'poll_answer_votes', op: 'delete', match: { poll_id: poll.id, voter: me, author: a.user_id, n: a.n } })
      : await dbWrite({ table: 'poll_answer_votes', op: 'insert', values: { poll_id: poll.id, author: a.user_id, n: a.n } })
    if (error) { notify(errMsg(error)); setReload((r) => r + 1) }
  }

  // Passer au vote (créateur ; les admins aussi depuis la page du sondage) : le serveur vérifie le droit
  const startVote = async () => {
    if (!(await ask('Clôturer les réponses et passer au vote ?'))) return
    const { error } = await supabase.rpc('close_poll', { p: poll.id, at_: closeNow() })
    if (error) return notify(errMsg(error))
    onChanged?.()
  }

  const values = answers.map((a) => a.value).filter((v): v is number => v !== null)
  const avg = values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0
  const type = POLL_TYPES.find((t) => t.key === kind)

  // Résultats : étoiles et notes = une ligne par note donnée ; % et nombre = une ligne par personne
  type Row = { key: string; label: string; right: string; who: string[]; pct: number; on: boolean }
  let rows: Row[] = []
  if (kind === 'stars' || kind === 'scale') {
    const notes = kind === 'stars' ? [5, 4, 3, 2, 1] : [...new Set(values)].sort((a, b) => b - a)
    rows = notes.map((n) => {
      const who = answers.filter((a) => a.value === n).map((a) => a.user_id)
      return { key: String(n), label: answerLabel(kind, n), right: String(who.length), who: who.map(nameOf), pct: answers.length ? (who.length / answers.length) * 100 : 0, on: mine?.value === n }
    }).filter((r) => kind === 'stars' || r.who.length)
  } else if (kind === 'percent' || kind === 'number') {
    const maxAbs = Math.max(...values.map(Math.abs), 1)
    rows = [...answers].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).map((a) => ({
      key: a.user_id, label: nameOf(a.user_id), right: answerLabel(kind, a.value), who: [], on: a.user_id === me,
      pct: kind === 'percent' ? a.value ?? 0 : (Math.abs(a.value ?? 0) / maxAbs) * 100,
    }))
  }
  // Texte : les miennes d'abord ; en vote, ordre fixe (rien ne bouge sous le doigt) ; vote clôturé : les plus votées d'abord
  const votesOf = (a: Answer) => avotes.filter((v) => v.author === a.user_id && v.n === a.n)
  const maxVotes = Math.max(1, ...answers.map((a) => votesOf(a).length))
  const texts = voteClosed ? [...answers].sort((a, b) => votesOf(b).length - votesOf(a).length)
    : voting ? answers
    : [...answers].sort((a, b) => (a.user_id === me ? -1 : b.user_id === me ? 1 : 0))
  const shown = compact && !open ? rows.slice(0, MAX) : rows
  const shownTexts = compact && !open ? texts.slice(0, MAX) : texts
  const hidden = (kind === 'text' ? texts.length : rows.length) - MAX

  const editLabel = voting ? (myVotes.length ? 'Modifier' : 'Voter') : mine ? (multi ? 'Ajouter' : 'Modifier') : 'Répondre'

  return (
    <div className={`poll${compact ? ' compact' : ''}`} onClick={(e) => e.stopPropagation()}>
      {!compact && <div className="poll-question">{poll.question}</div>}
      <div className="poll-meta">{type?.emoji} {type?.label}{multi ? ' · plusieurs réponses' : ''} · {answers.length} réponse{answers.length > 1 ? 's' : ''}
        {voting ? <b> · 🗳️ Vote en cours{poll.vote_closes_at ? ` jusqu'au ${fmtDate(poll.vote_closes_at)}` : ''}</b>
          : voteClosed ? <b className="poll-closed"> · 🔒 Vote clôturé</b>
          : closed ? <b className="poll-closed"> · 🔒 Clôturé</b>
          : poll.closes_at && <span> · clôture {fmtDate(poll.closes_at)}</span>}
        {!closed && poll.vote_after && <span> · puis vote ({perPerson} vote{perPerson > 1 ? 's' : ''} chacun)</span>}
        {compact && (voting || !closed) && <button className="poll-edit" onClick={() => { setOpen(!unlocked); setUnlocked(!unlocked) }}>
          {unlocked ? <><IconCheck size={13} /> Terminer</> : <><IconPencil size={13} /> {editLabel}</>}</button>}</div>

      {canAnswer && <div className="poll-input">
        {kind === 'stars' && <div className="poll-stars" role="radiogroup" aria-label="Ta note">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={(mine?.value ?? 0) >= n ? 'on' : ''} aria-label={`${n} étoile${n > 1 ? 's' : ''}`} onClick={() => submit(n, null)}>★</button>
          ))}
        </div>}
        {kind === 'scale' && <div className="poll-scale" role="radiogroup" aria-label="Ta note">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button key={n} className={mine?.value === n ? 'on' : ''} onClick={() => submit(n, null)}>{n}</button>
          ))}
        </div>}
        {kind === 'percent' && <div className="poll-percent">
          <input type="range" min={0} max={100} step={5} value={draft || '50'} onChange={(e) => setDraft(e.target.value)} aria-label="Pourcentage" />
          <b>{draft || 50} %</b>
          <button className="btn primary small" onClick={sendDraft}>{mine ? 'Changer' : 'Valider'}</button>
        </div>}
        {kind === 'number' && <div className="poll-free">
          <input inputMode="decimal" placeholder="Ton nombre" value={draft} maxLength={15} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendDraft()} />
          <button className="btn primary small" onClick={sendDraft}>{mine ? 'Changer' : 'Valider'}</button>
        </div>}
        {kind === 'text' && <div className="poll-free">
          <textarea rows={2} placeholder={multi && mine ? 'Une autre réponse' : 'Ta réponse'} value={draft} maxLength={500} onChange={(e) => setDraft(e.target.value)} />
          <button className="btn primary small" onClick={sendDraft}>{multi ? 'Ajouter' : mine ? 'Changer' : 'Envoyer'}</button>
        </div>}
        {mine && !multi && <button className="link-btn poll-remove" onClick={() => remove()}>Retirer ma réponse</button>}
      </div>}

      {kind !== 'text' && values.length > 0 && <div className="poll-avg">
        <span>Moyenne</span>
        <b>{kind === 'stars' && <span className="poll-avg-stars" style={{ ['--p' as string]: `${(avg / 5) * 100}%` }}>★★★★★</span>}{averageLabel(kind, avg)}</b>
        {kind === 'number' && values.length > 1 && <small>min {fmtNum(Math.min(...values))} · max {fmtNum(Math.max(...values))}</small>}
      </div>}

      {kind !== 'text' && shown.map((r) => (
        <div key={r.key} className={`poll-option closed${r.on ? ' on' : ''}`}>
          <span className="poll-bar" style={{ width: `${r.pct}%` }} />
          <span className="poll-label">{r.label}</span>
          <span className="poll-count">{r.right}</span>
          {r.who.length > 0 && <small className="poll-who">{r.who.join(', ')}</small>}
        </div>
      ))}

      {kind === 'text' && poll.vote_after && !closed && <div className="poll-phase">
        <span>🗳️ Le vote sur les réponses commence à la clôture{poll.closes_at ? ` (${fmtDate(poll.closes_at)})` : ''}.</span>
        {poll.owner_id === me && answers.length > 0 && <button className="btn primary small" onClick={startVote}>Clôturer les réponses et passer au vote</button>}
      </div>}
      {voting && !locked && <p className="poll-left">{left > 0 ? `Il te reste ${left} vote${left > 1 ? 's' : ''} sur ${perPerson}` : 'Tous tes votes sont utilisés · touche un vote pour le retirer'}</p>}
      {kind === 'text' && voteMode && shownTexts.map((a) => {
        const vs = votesOf(a)
        const on = vs.some((v) => v.voter === me)
        return (
          <button key={keyOf(a)} className={`poll-option${on ? ' on' : ''}${!voting || locked ? ' closed' : ''}`} aria-disabled={!voting || locked} onClick={() => toggleVote(a)}>
            <span className="poll-bar" style={{ width: `${(vs.length / maxVotes) * 100}%` }} />
            <span className="poll-label"><span className="poll-check" />{a.body}</span>
            <span className="poll-count">{vs.length}</span>
            <small className="poll-who">par {nameOf(a.user_id)}{vs.length > 0 && ` · ${vs.map((v) => nameOf(v.voter)).join(', ')}`}</small>
          </button>
        )
      })}
      {kind === 'text' && !voteMode && shownTexts.map((a) => (
        <div key={keyOf(a)} className={`poll-text${a.user_id === me ? ' on' : ''}`}>
          <small>{nameOf(a.user_id)}</small>
          <span>{a.body}</span>
          {multi && a.user_id === me && canAnswer && <button className="icon-btn poll-text-del" onClick={() => remove(a.n)} aria-label="Retirer"><IconClose size={16} /></button>}
        </div>
      ))}
      {answers.length === 0 && <p className="muted small poll-none">Pas encore de réponse.</p>}
      {compact && !open && hidden > 0 && <button className="poll-more" onClick={() => setOpen(true)}>
        +{hidden} autre{hidden > 1 ? 's' : ''} réponse{hidden > 1 ? 's' : ''}</button>}
    </div>
  )
}
