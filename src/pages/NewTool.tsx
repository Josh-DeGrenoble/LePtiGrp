import { useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { LimitedInput } from '../components/LimitedInput'
import { ShareChooser } from '../components/ShareChooser'
import { notify } from '../components/Dialog'
import { DatePicker, dateLabel } from '../components/DatePicker'
import { errMsg } from '../lib/supabase'
import { useMe } from '../lib/auth'
import { TOOLS, createTool, type Share, type ToolKind } from '../lib/tools'

/** Création d'un pense-bête, de comptes ou d'un Père Noël secret, avec le choix du partage */
export default function NewTool({ kind }: { kind: Exclude<ToolKind, 'polls'> }) {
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
  const [busy, setBusy] = useState(false)
  const valid = !!title.trim() && (share.mode !== 'conv' || !!share.conv)

  const create = async () => {
    setBusy(true)
    try {
      const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
      const fields = kind === 'santa' ? { title: title.trim(), budget: budget.trim() || null, exchange_day: exchange && ymd(exchange) }
        : { name: title.trim() }
      const item = await createTool(kind, fields, share, me)
      nav(`/${kind}/${item.id}`, { replace: true, state: { from: backTo, root: st?.root } })
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }

  return (
    <Screen header={<><BackButton to={backTo} /><h1>{t.newTitle}</h1><span className="icon-btn" /></>} footer={
      <div className="footer-bar"><button className="btn primary wide" disabled={!valid || busy} onClick={create}>Créer</button></div>
    }>
      <div className="card form">
        <LimitedInput placeholder={t.placeholder} value={title} max={kind === 'santa' ? 60 : 40} onChange={(e) => setTitle(e.target.value)} autoFocus />
      </div>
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
