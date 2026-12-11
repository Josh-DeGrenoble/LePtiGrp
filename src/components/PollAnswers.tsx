import { useEffect, useState } from 'react'
import { supabase, errMsg, type Answer, type Poll, type PollKind } from '../lib/supabase'
import { readCache, writeCache } from '../lib/network'
import { dbWrite, flushWrites } from '../lib/offlineDb'
import { useMe } from '../lib/auth'
import { usePeople } from '../lib/tools'
import { POLL_TYPES, answerLabel, averageLabel, fmtNum } from '../lib/polls'
import { notify } from './Dialog'
import { IconCheck, IconPencil } from './Icons'

const MAX = 5

/**
 * Sondage à réponse libre (étoiles, note /10, %, nombre, texte) : une réponse par personne (poll_answers).
 * Même verrouillage que les choix dans le chat : « Répondre » / « Modifier » pour ouvrir, « Terminer » pour refermer.
 */
export function PollAnswers({ poll, compact, version = 0 }: { poll: Poll; compact?: boolean; version?: number }) {
  const me = useMe()
  const kind = (poll.kind ?? 'choice') as Exclude<PollKind, 'choice'>
  const [answers, setAnswers] = useState<Answer[]>(() => readCache<Answer[]>(`answers:${poll.id}`, []))
  const people = usePeople(poll)
  const nameOf = (uid: string) => (uid === me ? 'moi' : people.find((p) => p.id === uid)?.display_name ?? '?')
  const [reload, setReload] = useState(0)
  const [unlocked, setUnlocked] = useState(false)
  const [open, setOpen] = useState(false)
  const mine = answers.find((a) => a.user_id === me)
  // brouillon : curseur %, nombre, texte (les étoiles et notes partent d'un appui)
  const [draft, setDraft] = useState<string>('')
  useEffect(() => {
    setDraft(mine ? (kind === 'text' ? mine.body ?? '' : String(mine.value ?? '')) : kind === 'percent' ? '50' : '')
  }, [mine?.value, mine?.body]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const load = async () => {
      await flushWrites()
      const { data } = await supabase.from('poll_answers').select('*').eq('poll_id', poll.id)
      if (data) { setAnswers(data); writeCache(`answers:${poll.id}`, data) }
    }
    load()
    const ch = supabase.channel(`answers-${poll.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'poll_answers', filter: `poll_id=eq.${poll.id}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [poll.id, version, reload])

  const closed = !!poll.closes_at && Date.parse(poll.closes_at) <= Date.now()
  const closesLabel = poll.closes_at && new Date(poll.closes_at).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const locked = !!compact && !closed && !unlocked
  const canAnswer = !closed && !locked

  const set = (next: Answer[]) => { setAnswers(next); writeCache(`answers:${poll.id}`, next) }
  const submit = async (value: number | null, body: string | null) => {
    if (closed) return notify('Ce sondage est clôturé.')
    if (compact) setUnlocked(false)
    set([...answers.filter((a) => a.user_id !== me), { poll_id: poll.id, user_id: me, value, body }])
    const { error } = await dbWrite({ table: 'poll_answers', op: 'upsert', onConflict: 'poll_id,user_id', values: { poll_id: poll.id, user_id: me, value, body } })
    if (error) { notify(errMsg(error)); setReload((n) => n + 1) }
  }
  const remove = async () => {
    set(answers.filter((a) => a.user_id !== me))
    const { error } = await dbWrite({ table: 'poll_answers', op: 'delete', match: { poll_id: poll.id, user_id: me } })
    if (error) { notify(errMsg(error)); setReload((n) => n + 1) }
  }
  const sendDraft = () => {
    if (kind === 'text') return draft.trim() ? submit(null, draft.trim()) : notify('Écris ta réponse.')
    const v = Number(draft.replace(',', '.').replace(/\s/g, ''))
    if (draft.trim() === '' || !Number.isFinite(v)) return notify('Donne un nombre.')
    submit(kind === 'percent' ? Math.round(v) : v, null)
  }

  const values = answers.map((a) => a.value).filter((v): v is number => v !== null)
  const avg = values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0
  const type = POLL_TYPES.find((t) => t.key === kind)

  // Résultats : étoiles et notes = une ligne par note donnée ; % et nombre = une ligne par personne ; texte = les réponses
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
  const shown = compact && !open ? rows.slice(0, MAX) : rows
  const texts = [...answers].sort((a, b) => (a.user_id === me ? -1 : b.user_id === me ? 1 : 0))
  const shownTexts = compact && !open ? texts.slice(0, MAX) : texts
  const hidden = (kind === 'text' ? texts.length : rows.length) - MAX

  return (
    <div className={`poll${compact ? ' compact' : ''}`} onClick={(e) => e.stopPropagation()}>
      {!compact && <div className="poll-question">{poll.question}</div>}
      <div className="poll-meta">{type?.emoji} {type?.label} · {answers.length} réponse{answers.length > 1 ? 's' : ''}
        {closed ? <b className="poll-closed"> · 🔒 Clôturé</b> : closesLabel && <span> · clôture {closesLabel}</span>}
        {compact && !closed && <button className="poll-edit" onClick={() => { setOpen(!unlocked); setUnlocked(!unlocked) }}>
          {unlocked ? <><IconCheck size={13} /> Terminer</> : <><IconPencil size={13} /> {mine ? 'Modifier' : 'Répondre'}</>}</button>}</div>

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
          <textarea rows={2} placeholder="Ta réponse" value={draft} maxLength={500} onChange={(e) => setDraft(e.target.value)} />
          <button className="btn primary small" onClick={sendDraft}>{mine ? 'Changer' : 'Envoyer'}</button>
        </div>}
        {mine && <button className="link-btn poll-remove" onClick={remove}>Retirer ma réponse</button>}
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
      {kind === 'text' && shownTexts.map((a) => (
        <div key={a.user_id} className={`poll-text${a.user_id === me ? ' on' : ''}`}>
          <small>{nameOf(a.user_id)}</small>
          <span>{a.body}</span>
        </div>
      ))}
      {answers.length === 0 && <p className="muted small poll-none">Pas encore de réponse.</p>}
      {compact && !open && hidden > 0 && <button className="poll-more" onClick={() => setOpen(true)}>
        +{hidden} autre{hidden > 1 ? 's' : ''} réponse{hidden > 1 ? 's' : ''}</button>}
    </div>
  )
}
