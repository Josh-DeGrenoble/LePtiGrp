import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { errMsg } from '../lib/supabase'
import { getGlass, isWidgetLinked, linkWidget, setGlass, type Glass, type WidgetKind } from '../lib/widget'
import { notify } from './Dialog'
import { IconCalendar, IconCheck, IconClock, IconSun } from './Icons'
import { SGroup, SRow } from './SettingsRow'

/** « Ajouter » un widget : liaison du compte et fenêtre d'ajout d'Android dans le même geste */
export function WidgetButtons({ more, fresh }: { more?: boolean; fresh?: boolean }) {
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const [glass, pick] = useState(getGlass)
  const add = async (kind?: WidgetKind) => {
    if (busy) return
    setBusy(true)
    try { const u = await linkWidget(kind, fresh); setUrl(u); location.href = u } catch (e) { notify(errMsg(e)) }
    setBusy(false)
  }
  // déjà relié : la nouvelle couleur part tout de suite vers les widgets posés
  const choose = (g: Glass) => { pick(g); setGlass(g); if (isWidgetLinked() && !fresh) add() }
  return (
    <SGroup title="Widgets" note={url ? <a href={url}>Rien ne s'est passé ? Touche ici</a> : "Le widget arrive sur ton écran d'accueil, déjà relié à ton compte."}>
      <SRow icon={<IconClock />} label="Ajouter « Heure et journée »" sub="Heure, météo, 7 jours et événements, fond transparent" chevron={false} onClick={() => add('big')} />
      <SRow icon={null} label="Son fond" right={<span className="widget-glass">{(['black', 'white'] as const).map(g =>
        <button key={g} className={`pref-chip${glass === g ? ' on' : ''}`} aria-pressed={glass === g} onClick={() => choose(g)}>{g === 'black' ? 'Noir' : 'Blanc'}</button>)}</span>} />
      <SRow icon={<IconSun />} label="Ajouter « Ma journée »" sub="Météo du jour, 7 jours et événements" chevron={false} onClick={() => add('day')} />
      <SRow icon={<IconCalendar />} label="Ajouter « Ma semaine »" sub="Météo des 7 jours, sur une ligne" chevron={false} onClick={() => add('week')} />
      {more && <SRow icon={<IconCheck />} label="Mettre à jour ou délier" sub="Ville, thème ou couleur changés" onClick={() => nav('/widget', { state: { from: '/settings' } })} />}
    </SGroup>
  )
}
