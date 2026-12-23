import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton, goBack } from '../components/BackButton'
import { LimitedInput } from '../components/LimitedInput'
import { ShareChooser } from '../components/ShareChooser'
import { Sheet, Toggle } from '../components/Sheet'
import { InfoDot } from '../components/InfoDot'
import { notify } from '../components/Dialog'
import { IconClose } from '../components/Icons'
import { DatePicker, dateLabel } from '../components/DatePicker'
import { WeekPicker } from '../components/WeekPicker'
import { supabase, errMsg, type VoteMode } from '../lib/supabase'
import { useMe } from '../lib/auth'
import { TOOLS, createTool, type Share, type ToolKind } from '../lib/tools'
import { NEW_POLL_TYPES, VOTE_MODES, type PollType } from '../lib/polls'

/** Création d'un pense-bête, de comptes ou d'un sondage, avec le choix du partage */
export default function NewTool({ kind }: { kind: ToolKind }) {
  const me = useMe()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const st = useLocation().state as { from?: string; root?: string } | null
  const backTo = st?.from ?? `/${kind}`
  const t = TOOLS[kind]
  const [title, setTitle] = useState(params.get('q') ?? '')
  const [share, setShare] = useState<Share>(() => ({ mode: params.get('conv') ? 'conv' : kind === 'santa' ? 'free' : 'me', conv: params.get('conv'), ids: [] }))
  const [budget, setBudget] = useState('')
  const [exchange, setExchange] = useState<Date | null>(null)
  const [options, setOptions] = useState(['', ''])
  const [multiple, setMultiple] = useState(false)
  const [pollType, setPollType] = useState<PollType>('choice')
  const byDates = pollType === 'dates'
  const isText = pollType === 'text'  // pas de réponses à écrire
  const [dates, setDates] = useState<Date[]>([])
  // Options avancées des sondages : façon de voter (choix : directement ; texte : après la clôture des réponses), clôture programmée
  const [advanced, setAdvanced] = useState(false)
  const [voteAfter, setVoteAfter] = useState(false)
  const [voteMode, setVoteMode] = useState<VoteMode>('votes')
  const [votesPer, setVotesPer] = useState(1)
  const [closeDay, setCloseDay] = useState<Date | null>(null)  // null = pas de clôture programmée
  const [closeTime, setCloseTime] = useState('20:00')
  const rated = pollType === 'choice' && voteMode !== 'votes'  // choix à noter au lieu de cocher
  const closesAt = (() => {
    if (!closeDay || !closeTime) return null
    const [h, m] = closeTime.split(':').map(Number); const d = new Date(closeDay); d.setHours(h, m, 0, 0); return d
  })()
  const advCount = (multiple && !rated ? 1 : 0) + (rated || (isText && voteAfter) ? 1 : 0) + (closesAt ? 1 : 0)
  const [busy, setBusy] = useState(false)
  const filled = byDates ? dates.map(dateLabel) : options.map((o) => o.trim()).filter(Boolean)
  const valid = !!title.trim() && (share.mode !== 'conv' || !!share.conv) && (kind !== 'polls' || isText || filled.length >= 2)

  const create = async () => {
    setBusy(true)
    try {
      const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const adv = { ...(closesAt && { closes_at: closesAt.toISOString() }), ...(rated && { vote_mode: voteMode }), ...(isText && voteAfter && { vote_after: true, vote_mode: voteMode, votes_per_person: votesPer }) }
      const fields = kind === 'polls' ? isText ? { question: title.trim(), options: [], multiple, kind: pollType, ...adv }
        : { question: title.trim(), options: filled, multiple: multiple && !rated, ...(byDates && { dates: dates.map(ymd) }), ...adv }
        : kind === 'santa' ? { title: title.trim(), budget: budget.trim() || null, exchange_day: exchange && ymd(exchange) }
        : { name: title.trim() }
      const item = await createTool(kind, fields, share, me)
      // Un sondage de conv apparaît aussi dans le chat, comme un message votable
      if (kind === 'polls' && item.conversation_id) {
        const { error } = await supabase.from('messages').insert({ conversation_id: item.conversation_id, content: `📊 Sondage : ${title.trim()}`, poll_id: item.id })
        if (error) throw error
        return goBack(nav, `/c/${item.conversation_id}`)
      }
      nav(`/${kind}/${item.id}`, { replace: true, state: { from: backTo, root: st?.root } })
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }

  const setOption = (i: number, v: string) => {
    const next = options.map((o, j) => (j === i ? v : o))
    // une case vide de plus apparaît dès qu'on remplit la dernière (10 max)
    if (i === next.length - 1 && v && next.length < 31) next.push('')
    setOptions(next)
  }

  return (
    <Screen header={<><BackButton to={backTo} /><h1>{t.newTitle}</h1><span className="icon-btn" /></>} footer={
      <div className="footer-bar"><button className="btn primary wide" disabled={!valid || busy} onClick={create}>Créer</button></div>
    }>
      <div className="card form">
        <LimitedInput placeholder={t.placeholder} value={title} max={kind === 'polls' ? 200 : kind === 'santa' ? 60 : 40} onChange={(e) => setTitle(e.target.value)} autoFocus />
      </div>
      {kind === 'polls' && <>
        <div className="section-title">Type de réponse</div>
        <div className="poll-types">
          {NEW_POLL_TYPES.map((pt) => (
            // pour trouver une date, on peut en général cocher plusieurs jours
            <button key={pt.key} className={pollType === pt.key ? 'on' : ''} onClick={() => { setPollType(pt.key); if (pt.key === 'dates') setMultiple(true) }}>
              <span>{pt.emoji}</span>{pt.label}<InfoDot text={pt.hint} />
            </button>
          ))}
          <button className={`poll-adv${advCount ? ' on' : ''}`} onClick={() => setAdvanced(true)}>
            <span>⚙️</span>Avancé{advCount > 0 && <i>{advCount}</i>}
          </button>
        </div>
        {isText ? null : byDates ? <DatePicker value={dates} onChange={setDates} max={31} /> : <div className="poll-options-edit">
          {options.map((o, i) => (
            <div key={i} className="inline-form">
              <LimitedInput placeholder={`Réponse ${i + 1}`} value={o} max={80} onChange={(e) => setOption(i, e.target.value)} />
              {options.length > 2 && <button className="icon-btn" onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label="Retirer"><IconClose /></button>}
            </div>
          ))}
        </div>}
        <Sheet open={advanced} onClose={() => setAdvanced(false)} title="Options avancées">
          {!rated && <div className="toggle-info">
            <Toggle label={isText ? 'Plusieurs réponses par personne' : 'Plusieurs réponses possibles'} checked={multiple} onChange={setMultiple} />
            <InfoDot text={isText ? 'Chacun peut écrire plusieurs réponses (20 max).' : 'Chacun peut cocher plusieurs réponses.'} />
          </div>}
          {isText && <div className="toggle-info">
            <Toggle label="Voter ensuite pour les réponses" checked={voteAfter} onChange={setVoteAfter} />
            <InfoDot text="À la clôture, les réponses de chacun deviennent des choix et tout le monde vote." />
          </div>}
          {(pollType === 'choice' || (isText && voteAfter)) && <>
            <div className="section-title">Façon de voter</div>
            <div className="segmented poll-modes" role="group" aria-label="Façon de voter">
              {VOTE_MODES.map((m) => <button key={m.key} className={voteMode === m.key ? 'on' : ''} aria-pressed={voteMode === m.key} onClick={() => setVoteMode(m.key)}>{m.label}</button>)}
            </div>
            {voteMode !== 'votes' && <p className="muted small">{VOTE_MODES.find((m) => m.key === voteMode)!.hint}</p>}
          </>}
          {isText && voteAfter && voteMode === 'votes' && <div className="poll-stepper">
            <span>Votes par personne</span>
            <button className="icon-btn" disabled={votesPer <= 1} onClick={() => setVotesPer(votesPer - 1)} aria-label="Moins">−</button>
            <b>{votesPer}</b>
            <button className="icon-btn" disabled={votesPer >= 10} onClick={() => setVotesPer(votesPer + 1)} aria-label="Plus">+</button>
          </div>}
          <div className="toggle-info">
            {/* activée : demain par défaut, à changer dans le calendrier */}
            <Toggle label="Clôture programmée" checked={!!closeDay} onChange={(on) => { const d = new Date(); d.setDate(d.getDate() + 1); setCloseDay(on ? d : null) }} />
            <InfoDot text="Le sondage se clôture tout seul à la date choisie." />
          </div>
          {closeDay && <div className="fade-in">
            <WeekPicker value={closeDay} onChange={(d) => d && setCloseDay(d)} />
            <input type="time" value={closeTime} onChange={(e) => setCloseTime(e.target.value)} aria-label="Heure de clôture" />
          </div>}
          <button className="btn primary wide" onClick={() => setAdvanced(false)}>OK</button>
        </Sheet>
      </>}
      {kind === 'santa' && <>
        <div className="card form">
          <LimitedInput placeholder="Budget (ex. : 20 €), facultatif" value={budget} max={30} onChange={(e) => setBudget(e.target.value)} />
        </div>
        <div className="section-title">Échange des cadeaux {exchange ? `: ${dateLabel(exchange)}` : '(facultatif)'}</div>
        <DatePicker value={exchange ? [exchange] : []} onChange={(d) => setExchange(d[0] ?? null)} max={1} single />
      </>}
      <div className="section-title">{kind === 'santa' ? 'Qui participe' : 'Partagé avec'}</div>
      <ShareChooser value={share} onChange={setShare} noSolo={kind === 'santa'} />
      {kind === 'santa' && <p className="muted small share-hint">Quelqu'un n'a pas l'appli ? Tu pourras l'ajouter avec son mail juste après. Il faut 3 participants en tout pour lancer le tirage.</p>}
    </Screen>
  )
}
