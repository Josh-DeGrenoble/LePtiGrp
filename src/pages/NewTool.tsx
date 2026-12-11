import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton, goBack } from '../components/BackButton'
import { LimitedInput } from '../components/LimitedInput'
import { ShareChooser } from '../components/ShareChooser'
import { Sheet, Toggle } from '../components/Sheet'
import { notify } from '../components/Dialog'
import { IconClose } from '../components/Icons'
import { DatePicker, dateLabel } from '../components/DatePicker'
import { supabase, errMsg } from '../lib/supabase'
import { useMe } from '../lib/auth'
import { TOOLS, createTool, type Share, type ToolKind } from '../lib/tools'
import { POLL_TYPES, type PollType } from '../lib/polls'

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
  const free = pollType !== 'choice' && pollType !== 'dates'  // étoiles, note, %, nombre, texte : pas de réponses à écrire
  const [dates, setDates] = useState<Date[]>([])
  // Options avancées des sondages : vote sur les réponses (texte), votes par personne, clôture programmée
  const [advanced, setAdvanced] = useState(false)
  const [voteAfter, setVoteAfter] = useState(false)
  const [votesPer, setVotesPer] = useState(1)
  const [closeDay, setCloseDay] = useState<Date[]>([])
  const [closeTime, setCloseTime] = useState('20:00')
  const isText = pollType === 'text'
  const canMulti = pollType === 'choice' || pollType === 'dates' || isText
  const closesAt = (() => {
    if (closeDay.length !== 1 || !closeTime) return null
    const [h, m] = closeTime.split(':').map(Number); const d = new Date(closeDay[0]); d.setHours(h, m, 0, 0); return d
  })()
  const advCount = (isText && voteAfter ? 1 : 0) + (closesAt ? 1 : 0)
  const [busy, setBusy] = useState(false)
  const filled = byDates ? dates.map(dateLabel) : options.map((o) => o.trim()).filter(Boolean)
  // Père Noël secret : au moins 3 personnes (moi + 2 amis), ou une conv
  const valid = !!title.trim() && (share.mode !== 'conv' || !!share.conv) && (kind !== 'polls' || free || filled.length >= 2)
    && (kind !== 'santa' || share.mode === 'conv' || share.ids.length >= 2)

  const create = async () => {
    setBusy(true)
    try {
      const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const adv = { ...(closesAt && { closes_at: closesAt.toISOString() }), ...(isText && voteAfter && { vote_after: true, votes_per_person: votesPer }) }
      const fields = kind === 'polls' ? free ? { question: title.trim(), options: [], multiple: isText && multiple, kind: pollType, ...adv }
        : { question: title.trim(), options: filled, multiple, ...(byDates && { dates: dates.map(ymd) }), ...adv }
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
          {POLL_TYPES.map((pt) => (
            // pour trouver une date, on peut en général cocher plusieurs jours
            <button key={pt.key} className={pollType === pt.key ? 'on' : ''} onClick={() => { setPollType(pt.key); if (pt.key === 'dates') setMultiple(true) }}>
              <span>{pt.emoji}</span>{pt.label}
            </button>
          ))}
          <button className={`poll-adv${advCount ? ' on' : ''}`} onClick={() => setAdvanced(true)}>
            <span>⚙️</span>Options avancées{advCount > 0 && <i>{advCount}</i>}
          </button>
        </div>
        <p className="muted small poll-type-hint">{POLL_TYPES.find((pt) => pt.key === pollType)?.hint}</p>
        {free ? null : byDates ? <DatePicker value={dates} onChange={setDates} max={31} /> : <div className="poll-options-edit">
          {options.map((o, i) => (
            <div key={i} className="inline-form">
              <LimitedInput placeholder={`Réponse ${i + 1}`} value={o} max={80} onChange={(e) => setOption(i, e.target.value)} />
              {options.length > 2 && <button className="icon-btn" onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label="Retirer"><IconClose /></button>}
            </div>
          ))}
        </div>}
        {canMulti && <Toggle label={isText ? 'Plusieurs réponses par personne' : 'Plusieurs réponses possibles'} checked={multiple} onChange={setMultiple} />}
        {advCount > 0 && <p className="muted small poll-type-hint">
          {[isText && voteAfter && `🗳️ Vote sur les réponses à la clôture (${votesPer} vote${votesPer > 1 ? 's' : ''} chacun)`,
            closesAt && `🔒 Clôture ${closesAt.toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`].filter(Boolean).join(' · ')}
        </p>}
        <Sheet open={advanced} onClose={() => setAdvanced(false)} title="Options avancées">
          {canMulti && <Toggle label={isText ? 'Plusieurs réponses par personne' : 'Plusieurs réponses possibles'} checked={multiple} onChange={setMultiple} />}
          {isText ? <>
            <Toggle label="Voter ensuite pour les réponses" checked={voteAfter} onChange={setVoteAfter} />
            <p className="muted small">À la clôture, les réponses de chacun deviennent des choix et tout le monde vote.</p>
            {voteAfter && <div className="poll-stepper">
              <span>Votes par personne</span>
              <button className="icon-btn" disabled={votesPer <= 1} onClick={() => setVotesPer(votesPer - 1)} aria-label="Moins">−</button>
              <b>{votesPer}</b>
              <button className="icon-btn" disabled={votesPer >= 10} onClick={() => setVotesPer(votesPer + 1)} aria-label="Plus">+</button>
            </div>}
          </> : <p className="muted small">Le vote sur les réponses existe pour les sondages ✍️ Texte.</p>}
          <div className="section-title">Clôture programmée {closesAt ? '' : '(facultatif)'}</div>
          <DatePicker value={closeDay} onChange={setCloseDay} max={1} single />
          {closeDay.length === 1 && <input type="time" value={closeTime} onChange={(e) => setCloseTime(e.target.value)} aria-label="Heure de clôture" />}
          {closeDay.length === 1 && <button className="link-btn" onClick={() => setCloseDay([])}>Pas de clôture programmée</button>}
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
      {kind === 'santa' && share.mode === 'free' && share.ids.length < 2 && <p className="muted small share-hint">Choisis au moins 2 amis (3 participants avec toi).</p>}
    </Screen>
  )
}
