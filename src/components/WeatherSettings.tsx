import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SGroup, SRow } from './SettingsRow'
import { IconCalendar, IconSun } from './Icons'
import { setHomeCalendar, useHomeCalendar } from '../lib/homeStrip'
import { getAutoPhoneCal, setAutoPhoneCal, type PhoneCal } from '../lib/phoneCalendar'
import { getWeatherSettings } from '../lib/weather'

/** Paramètres > Accueil, calendrier du téléphone et accès aux réglages de la météo (WeatherSettingsPage) */
export function WeatherSettings() {
  const nav = useNavigate()
  const s = getWeatherSettings()
  const cal = useHomeCalendar()
  return <>
    <SGroup title="Accueil">
      <label className="srow toggle-row">
        <span className="srow-icon"><IconCalendar /></span>
        <span className="srow-text">Afficher le calendrier</span>
        <input type="checkbox" checked={cal} onChange={(e) => setHomeCalendar(e.target.checked)} />
        <span className="toggle" />
      </label>
    </SGroup>
    <PhoneCalendar />
    <SGroup title="Météo">
      <SRow icon={<IconSun />} label="Réglages de la météo" sub={!s.on ? 'Désactivée' : s.city?.name ?? 'Ville à choisir'} onClick={() => nav('/meteo/reglages', { state: { from: '/settings' } })} />
    </SGroup>
  </>
}

/** Paramètres > Calendrier du téléphone : « Je viens » ouvre l'ajout (désactivé par défaut, sur cet appareil) */
function PhoneCalendar() {
  const [v, setV] = useState(getAutoPhoneCal)
  const save = (x: PhoneCal | null) => { setV(x); setAutoPhoneCal(x) }
  return <SGroup title="Calendrier du téléphone" note={v ? "Au « Je viens », l'appli calendrier s'ouvre : il reste à confirmer l'ajout." : 'Sinon : bouton « Ajouter à mon calendrier » sur chaque événement.'}>
    <label className="srow toggle-row">
      <span className="srow-icon"><IconCalendar /></span>
      <span className="srow-text">Ajouter quand je dis « Je viens »</span>
      <input type="checkbox" checked={!!v} onChange={(e) => save(e.target.checked ? 'google' : null)} />
      <span className="toggle" />
    </label>
    {v && <div className="ts-chips">
      {([['google', 'Google Agenda'], ['ics', 'Autre (.ics)']] as const).map(([k, l]) => (
        <button key={k} className={`pref-chip${v === k ? ' on' : ''}`} onClick={() => save(k)}>{l}</button>
      ))}
    </div>}
  </SGroup>
}
