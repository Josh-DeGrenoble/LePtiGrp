import { SGroup } from './SettingsRow'
import { IconCalendar } from './Icons'
import { setHomeCalendar, useHomeCalendar } from '../lib/homeStrip'

/** Paramètres > Accueil (calendrier du téléphone et météo : voir Calendrier > Réglages) */
export function HomeSettings() {
  const cal = useHomeCalendar()
  return <SGroup title="Accueil">
    <label className="srow toggle-row">
      <span className="srow-icon"><IconCalendar /></span>
      <span className="srow-text">Afficher le calendrier</span>
      <input type="checkbox" checked={cal} onChange={(e) => setHomeCalendar(e.target.checked)} />
      <span className="toggle" />
    </label>
  </SGroup>
}
