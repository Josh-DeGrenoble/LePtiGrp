import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { errMsg } from '../lib/supabase'
import { linkWidget, type WidgetKind } from '../lib/widget'
import { notify } from './Dialog'
import { IconCalendar, IconNext, IconSun } from './Icons'
import { SGroup, SRow } from './SettingsRow'

/** « Ajouter » un widget : liaison du compte et fenêtre d'ajout d'Android dans le même geste */
export function WidgetButtons({ more, fresh }: { more?: boolean; fresh?: boolean }) {
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const add = async (kind: WidgetKind) => {
    if (busy) return
    setBusy(true)
    try { const u = await linkWidget(kind, fresh); setUrl(u); location.href = u } catch (e) { notify(errMsg(e)) }
    setBusy(false)
  }
  return (
    <SGroup title="Widgets" note={url ? <a href={url}>Rien ne s'est passé ? Touche ici</a> : "Le widget arrive sur ton écran d'accueil, déjà relié à ton compte."}>
      <SRow icon={<IconSun />} label="Ajouter « Ma journée »" sub="Météo du jour, 7 jours et événements" chevron={false} onClick={() => add('day')} />
      <SRow icon={<IconCalendar />} label="Ajouter « Ma semaine »" sub="Météo des 7 jours, sur une ligne" chevron={false} onClick={() => add('week')} />
      {more && <SRow icon={<IconNext />} label="Mettre à jour ou délier" sub="Après un changement de ville, de thème ou de couleur" onClick={() => nav('/widget', { state: { from: '/settings' } })} />}
    </SGroup>
  )
}
