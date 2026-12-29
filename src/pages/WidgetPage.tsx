import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { BackButton } from '../components/BackButton'
import { WidgetButtons } from '../components/WidgetButtons'
import { ask, notify } from '../components/Dialog'
import { Screen } from '../components/Layout'
import { SGroup, SRow } from '../components/SettingsRow'
import { IconPinMap } from '../components/Icons'
import { errMsg } from '../lib/supabase'
import { getWeatherSettings } from '../lib/weather'
import { isWidgetLinked, linkWidget, unlinkWidgets, widgetCities } from '../lib/widget'

/** Relier les widgets Android au compte, ou leur envoyer les réglages à jour (ville, thème, couleur) */
export default function WidgetPage() {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const fresh = params.has('new'), absent = params.has('absent')
  const [linked, setLinked] = useState(() => isWidgetLinked() && !fresh)
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const weather = getWeatherSettings(), { on, city } = weather
  const go = async () => {
    setBusy(true)
    try {
      const u = await linkWidget(undefined, fresh)
      setUrl(u); setLinked(true)
      location.href = u
    } catch (e) { notify(errMsg(e)) }
    setBusy(false)
  }
  const unlink = async () => {
    if (!await ask('Délier tous tes widgets ? Ils n\'afficheront plus tes événements ni tes pense-bêtes.')) return
    try { await unlinkWidgets(); setLinked(false); setUrl('') } catch (e) { notify(errMsg(e)) }
  }
  return (
    <Screen header={<><BackButton to="/settings" /><h1>Widgets</h1><span className="icon-btn" /></>}>
      <div className="settings-page">
        {absent && <p className="error">L'appli Android LePtiGrp n'est pas installée sur ce téléphone.</p>}
        <p>{linked ? 'Tes widgets sont reliés. Touche le bouton pour leur envoyer ta ville, ton thème et ta couleur actuels.'
          : 'Relie les widgets à ton compte pour y voir tes événements et la météo.'}</p>
        <SGroup title="Météo" note="Tes villes favorites (6 au plus) sont au choix dans le widget Météo détaillée. Après un changement, touche « Mettre à jour les widgets ».">
          <SRow icon={<IconPinMap />} label="Ville et favorites" sub={!on ? 'Météo désactivée' : city ? widgetCities(weather).map((c) => c.name).join(', ') : 'À choisir'} onClick={() => nav('/meteo/reglages', { state: { from: '/widget' } })} />
        </SGroup>
        {(!on || !city) && <p className="muted small help">Sans ville, les widgets n'affichent que le calendrier. <Link to="/meteo/reglages" state={{ from: '/widget' }}>Choisir une ville</Link></p>}
        <button className="btn primary wide" disabled={busy} onClick={go}>{busy ? 'Un instant…' : linked ? 'Mettre à jour les widgets' : 'Relier les widgets'}</button>
        {/* si Chrome bloque l'ouverture automatique, un vrai lien marche toujours */}
        {url && <p className="center small"><a href={url}>Rien ne s'est passé ? Touche ici</a></p>}
        <WidgetButtons fresh={fresh && !linked} pick={/^\d+$/.test(params.get('pick') ?? '') ? params.get('pick')! : undefined} />
        <SGroup note="Les widgets lisent tes événements et les anniversaires de ton calendrier, et lisent et cochent les pense-bêtes que tu as choisis. Jamais tes messages.">
          <SRow icon={null} label="Délier tous mes widgets" danger chevron={false} onClick={unlink} />
        </SGroup>
      </div>
    </Screen>
  )
}
