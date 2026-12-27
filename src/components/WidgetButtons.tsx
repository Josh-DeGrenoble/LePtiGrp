import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { errMsg } from '../lib/supabase'
import { GLASSES, getGlass, isWidgetLinked, linkWidget, setGlass, type Glass, type WidgetKind } from '../lib/widget'
import { notify } from './Dialog'
import { IconCalendar, IconCheck, IconClock, IconSun } from './Icons'
import { SGroup, SRow } from './SettingsRow'

const GLASS_LABEL = { theme: 'Plein', black: 'Noir', white: 'Blanc' }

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
  // déjà relié : le nouveau fond part tout de suite vers les widgets posés
  const choose = (g: Glass) => { pick(g); setGlass(g); if (isWidgetLinked() && !fresh) add() }
  return (
    <>
      <SGroup title="Widgets" note={url ? <a href={url}>Rien ne s'est passé ? Touche ici</a> : "Le widget arrive sur ton écran d'accueil, déjà relié à ton compte."}>
        <SRow icon={<IconClock />} label="Ajouter « Heure et journée »" sub="Heure, météo, 7 jours et événements" chevron={false} onClick={() => add('big')} />
        <SRow icon={<IconSun />} label="Ajouter « Ma journée »" sub="Météo du jour, 7 jours et événements" chevron={false} onClick={() => add('day')} />
        <SRow icon={<IconCalendar />} label="Ajouter « Ma semaine »" sub="Météo des 7 jours, sur une ligne" chevron={false} onClick={() => add('week')} />
        {more && <SRow icon={<IconCheck />} label="Mettre à jour ou délier" sub="Ville, thème ou couleur changés" onClick={() => nav('/widget', { state: { from: '/settings' } })} />}
      </SGroup>
      <SGroup title="Fond des widgets" note="Noir et blanc sont à moitié transparents, pour voir ta photo derrière.">
        <div className="ts-chips">
          {GLASSES.map((g) => <button key={g} className={`pref-chip${glass === g ? ' on' : ''}`} aria-pressed={glass === g} disabled={busy} onClick={() => choose(g)}>{GLASS_LABEL[g]}</button>)}
        </div>
      </SGroup>
    </>
  )
}
