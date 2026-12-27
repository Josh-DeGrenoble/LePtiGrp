import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { goBack } from '../components/BackButton'
import { LimitedInput } from '../components/LimitedInput'
import { ShareChooser } from '../components/ShareChooser'
import { notify } from '../components/Dialog'
import { IconCalendar, IconClock, IconClose, IconList, IconPencil, IconPoll, IconUsers } from '../components/Icons'
import { DatePicker, dateLabel } from '../components/DatePicker'
import { WeekPicker } from '../components/WeekPicker'
import { supabase, errMsg, type VoteMode } from '../lib/supabase'
import { useMe } from '../lib/auth'
import { createTool, type Share } from '../lib/tools'
import { cachedConversations } from '../lib/myConversations'
import { MAX_VOTES, type PollType } from '../lib/polls'

const TYPES = [
  { key: 'choice', label: 'Choix', Icon: IconList },
  { key: 'dates', label: 'Dates', Icon: IconCalendar },
  { key: 'text', label: 'Texte libre', Icon: IconPencil },
] as const satisfies { key: PollType; label: string; Icon: unknown }[]

/** Façon de voter d'un sondage à choix : cocher (une ou plusieurs réponses) ou noter chaque réponse */
type ChoiceMode = 'one' | 'many' | 'scale' | 'percent'
const CHOICE_MODES: { key: ChoiceMode; label: string; hint: string }[] = [
  { key: 'one', label: '1 choix', hint: 'Chacun choisit une seule réponse.' },
  { key: 'many', label: 'Plusieurs', hint: 'Chacun coche toutes les réponses qui lui vont.' },
  { key: 'scale', label: 'Note /10', hint: 'Chacun note chaque réponse de 1 à 10, la meilleure moyenne gagne.' },
  { key: 'percent', label: 'En %', hint: 'Chacun donne de 0 à 100 % à chaque réponse, la meilleure moyenne gagne.' },
]
const TEXT_MODES: { key: VoteMode; label: string }[] = [{ key: 'votes', label: 'Voter' }, { key: 'scale', label: 'Noter /10' }, { key: 'percent', label: 'Noter en %' }]

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Boutons côte à côte, un seul choisi */
function Choices<K extends string>({ label, items, value, onChange }: { label: string; items: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <div className="np-choices" role="group" aria-label={label}>
      {items.map((it) => <button type="button" key={it.key} className={value === it.key ? 'on' : ''} aria-pressed={value === it.key} onClick={() => onChange(it.key)}>{it.label}</button>)}
    </div>
  )
}

function Stepper({ label, text, onMinus, onPlus }: { label: string; text: string; onMinus?: () => void; onPlus?: () => void }) {
  return (
    <div className="ef-row np-stepper">
      <span className="ef-label">{label}</span>
      <button type="button" className="icon-btn" disabled={!onMinus} onClick={onMinus} aria-label="Moins">−</button>
      <b aria-live="polite">{text}</b>
      <button type="button" className="icon-btn" disabled={!onPlus} onClick={onPlus} aria-label="Plus">+</button>
    </div>
  )
}

/** Création d'un sondage : tout sur une page, en blocs (comme un événement), sans options cachées */
export default function NewPoll() {
  const me = useMe()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const st = useLocation().state as { from?: string; root?: string } | null
  const backTo = st?.from ?? '/polls'
  const [title, setTitle] = useState(params.get('q') ?? '')
  const [share, setShare] = useState<Share>(() => ({ mode: params.get('conv') ? 'conv' : 'me', conv: params.get('conv'), ids: [] }))
  const [type, setType] = useState<PollType>('choice')
  const [options, setOptions] = useState(['', ''])
  const [mode, setMode] = useState<ChoiceMode>('one')
  const [maxVotes, setMaxVotes] = useState<number | null>(null)  // null = sans limite
  const [dates, setDates] = useState<Date[]>([])
  const [manyDates, setManyDates] = useState(true)  // pour trouver une date, on peut en général en cocher plusieurs
  const [manyTexts, setManyTexts] = useState(false)
  const [voteAfter, setVoteAfter] = useState(false)
  const [textMode, setTextMode] = useState<VoteMode>('votes')
  const [votesPer, setVotesPer] = useState(1)
  const [closeDay, setCloseDay] = useState<Date | null>(null)  // null = pas de fin automatique
  const [closeTime, setCloseTime] = useState('20:00')
  const [busy, setBusy] = useState(false)

  const filled = type === 'dates' ? dates.map(dateLabel) : options.map((o) => o.trim()).filter(Boolean)
  const valid = !!title.trim() && (share.mode !== 'conv' || !!share.conv) && (type === 'text' || filled.length >= 2) && (!closeDay || !!closeTime)
  const convName = share.mode === 'conv' && share.conv ? cachedConversations().find((c) => c.id === share.conv)?.name : null

  const fields = () => {
    const question = title.trim()
    if (type === 'text') return { question, options: [], kind: type, multiple: manyTexts,
      ...(voteAfter && { vote_after: true, vote_mode: textMode, votes_per_person: votesPer }) }
    if (type === 'dates') return { question, options: filled, dates: dates.map(ymd), multiple: manyDates }
    return { question, options: filled, multiple: mode === 'many',
      ...(mode === 'many' && maxVotes && { votes_per_person: maxVotes }),
      ...((mode === 'scale' || mode === 'percent') && { vote_mode: mode }) }
  }
  const create = async () => {
    let closes: Date | null = null
    if (closeDay) {
      const [h, m] = closeTime.split(':').map(Number)
      closes = new Date(closeDay); closes.setHours(h, m, 0, 0)
      if (+closes <= Date.now()) return notify('La fin du sondage est déjà passée : choisis une date plus tard.')
    }
    setBusy(true)
    try {
      const item = await createTool('polls', { ...fields(), ...(closes && { closes_at: closes.toISOString() }) }, share, me)
      // Un sondage de conv apparaît aussi dans le chat, comme un message votable
      if (item.conversation_id) {
        const { error } = await supabase.from('messages').insert({ conversation_id: item.conversation_id, content: `📊 Sondage : ${title.trim()}`, poll_id: item.id })
        if (error) throw error
        return goBack(nav, `/c/${item.conversation_id}`)
      }
      nav(`/polls/${item.id}`, { replace: true, state: { from: backTo, root: st?.root } })
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }

  const setOption = (i: number, v: string) => {
    const next = options.map((o, j) => (j === i ? v : o))
    // une case vide de plus apparaît dès qu'on remplit la dernière (31 max)
    if (i === next.length - 1 && v && next.length < 31) next.push('')
    setOptions(next)
  }

  return (
    <Screen className="new-poll" header={<>
      <button type="button" className="icon-btn" onClick={() => goBack(nav, backTo)} aria-label="Fermer"><IconClose /></button>
      <h1>Nouveau sondage</h1><span className="icon-btn" /></>} footer={
      <div className="footer-bar"><button className="btn primary full-sheet-ok" disabled={!valid || busy} onClick={create}><span className="np-ok">{convName ? `Créer dans ${convName}` : 'Créer'}</span></button></div>
    }>
      <div className="event-form">
        <LimitedInput placeholder="Ta question" value={title} max={200} onChange={(e) => setTitle(e.target.value)} autoFocus />

        <div className="np-types" role="group" aria-label="Type de réponse">
          {TYPES.map(({ key, label, Icon }) => (
            <button type="button" key={key} className={type === key ? 'on' : ''} aria-pressed={type === key} onClick={() => setType(key)}><Icon size={18} />{label}</button>
          ))}
        </div>

        {type === 'choice' && <>
          <div className="ef-card np-answers">
            {options.map((o, i) => (
              <div key={i} className="np-answer">
                <LimitedInput placeholder={i < 2 ? `Réponse ${i + 1}` : 'Ajouter une réponse'} value={o} max={80} onChange={(e) => setOption(i, e.target.value)} />
                {options.length > 2 && (o || i < options.length - 1)
                  ? <button type="button" className="icon-btn" onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label="Retirer"><IconClose size={16} /></button>
                  : options.length > 2 && <span className="icon-btn" />}
              </div>
            ))}
          </div>
          <div className="ef-card">
            <div className="ef-row"><IconPoll size={20} /><span className="ef-label">Façon de voter</span></div>
            <Choices label="Façon de voter" items={CHOICE_MODES} value={mode} onChange={setMode} />
            <p className="muted small ef-hint">{mode === 'many' && maxVotes ? `Chacun coche ${maxVotes} réponses au maximum.` : CHOICE_MODES.find((m) => m.key === mode)!.hint}</p>
            {/* de « Sans limite » à 2, 3… 10 votes ; 1 seul vote = « 1 choix » */}
            {mode === 'many' && <Stepper label="Max par personne" text={maxVotes ? String(maxVotes) : 'Sans limite'}
              onMinus={maxVotes ? () => setMaxVotes(maxVotes > 2 ? maxVotes - 1 : null) : undefined}
              onPlus={(maxVotes ?? 0) < MAX_VOTES ? () => setMaxVotes(maxVotes ? maxVotes + 1 : 2) : undefined} />}
          </div>
        </>}

        {type === 'dates' && <>
          <div className="ef-card np-dates"><DatePicker value={dates} onChange={setDates} max={31} /></div>
          <div className="ef-card">
            <div className="ef-row"><IconPoll size={20} /><span className="ef-label">Façon de voter</span></div>
            <Choices label="Façon de voter" items={[{ key: 'one', label: '1 seule date' }, { key: 'many', label: 'Plusieurs dates' }]} value={manyDates ? 'many' : 'one'} onChange={(k) => setManyDates(k === 'many')} />
          </div>
        </>}

        {type === 'text' && <>
          <div className="ef-card">
            <div className="ef-row"><IconPencil size={20} /><span className="ef-label">Chacun peut écrire</span></div>
            <Choices label="Chacun peut écrire" items={[{ key: 'one', label: '1 réponse' }, { key: 'many', label: 'Plusieurs réponses' }]} value={manyTexts ? 'many' : 'one'} onChange={(k) => setManyTexts(k === 'many')} />
          </div>
          <div className="ef-card">
            <label className="ef-row toggle-row"><IconPoll size={20} /><span className="ef-label">Voter ensuite pour la meilleure</span>
              <input type="checkbox" checked={voteAfter} onChange={(e) => setVoteAfter(e.target.checked)} /><span className="toggle" /></label>
            {voteAfter && <>
              <Choices label="Façon de voter" items={TEXT_MODES} value={textMode} onChange={setTextMode} />
              <p className="muted small ef-hint">Le vote commence quand les réponses sont clôturées.</p>
              {textMode === 'votes' && <Stepper label="Votes par personne" text={String(votesPer)}
                onMinus={votesPer > 1 ? () => setVotesPer(votesPer - 1) : undefined} onPlus={votesPer < MAX_VOTES ? () => setVotesPer(votesPer + 1) : undefined} />}
            </>}
          </div>
        </>}

        <div className="ef-card">
          <label className="ef-row toggle-row"><IconClock size={20} /><span className="ef-label">{type === 'text' && voteAfter ? 'Fin automatique des réponses' : 'Fin automatique'}</span>
            {/* activée : demain par défaut */}
            <input type="checkbox" checked={!!closeDay} onChange={(e) => { const d = new Date(); d.setDate(d.getDate() + 1); setCloseDay(e.target.checked ? d : null) }} /><span className="toggle" /></label>
          {closeDay && <>
            <WeekPicker value={closeDay} onChange={(d) => d && setCloseDay(d)} />
            <label className="ef-row"><span className="ef-label muted">{dateLabel(closeDay)} à</span>
              <input type="time" value={closeTime} onChange={(e) => setCloseTime(e.target.value)} aria-label="Heure de fin" /></label>
          </>}
        </div>

        <div className="ef-card ef-share">
          <div className="ef-row"><IconUsers size={20} /><span className="ef-label">Partagé avec</span></div>
          <ShareChooser value={share} onChange={setShare} fold />
        </div>
      </div>
    </Screen>
  )
}
