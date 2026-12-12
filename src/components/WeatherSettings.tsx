import { useEffect, useState } from 'react'
import { SGroup, SRow } from './SettingsRow'
import { Sheet } from './Sheet'
import { IconCalendar, IconPinMap, IconSun } from './Icons'
import { setHomeCalendar, useHomeCalendar } from '../lib/homeStrip'
import { getAutoPhoneCal, setAutoPhoneCal, type PhoneCal } from '../lib/phoneCalendar'
import { getWeatherSettings, searchCities, setWeatherSettings, type City } from '../lib/weather'
import { useOnline } from '../lib/network'

/** Paramètres > Météo : interrupteur et ville (sur cet appareil) */
export function WeatherSettings() {
  const [s, setS] = useState(getWeatherSettings)
  const [picking, setPicking] = useState(false)
  const save = (next: typeof s) => { setS(next); setWeatherSettings(next) }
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
    <SGroup title="Météo" note="Sur les 7 premiers jours du calendrier de l'accueil, et dans le calendrier.">
      <label className="srow toggle-row">
        <span className="srow-icon"><IconSun /></span>
        <span className="srow-text">Afficher la météo</span>
        <input type="checkbox" checked={s.on} onChange={(e) => save({ ...s, on: e.target.checked })} />
        <span className="toggle" />
      </label>
      {s.on && <SRow icon={<IconPinMap />} label="Ville" sub={s.city ? [s.city.name, s.city.detail].filter(Boolean).join(' · ') : 'À choisir'} onClick={() => setPicking(true)} />}
    </SGroup>
    <CityPicker open={picking} onClose={() => setPicking(false)} onPick={(city) => { save({ ...s, city }); setPicking(false) }} />
  </>
}

function CityPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (c: City) => void }) {
  const online = useOnline()
  const [q, setQ] = useState('')
  const [res, setRes] = useState<City[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    const t = q.trim()
    if (t.length < 2) { setRes(null); return }
    let live = true
    const h = setTimeout(() => searchCities(t).then((r) => { if (live) { setRes(r); setErr('') } }).catch(() => { if (live) setErr('Recherche impossible pour le moment.') }), 350)
    return () => { live = false; clearTimeout(h) }
  }, [q])
  return (
    <Sheet open={open} onClose={() => { setQ(''); onClose() }} title="Ville de la météo" form autoFocus>
      <input type="search" placeholder="Ex. Grenoble" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
      {!online && <p className="muted small help">Hors ligne : la recherche reviendra avec le réseau.</p>}
      {err && <p className="muted small help">{err}</p>}
      {res?.length === 0 && <p className="muted small help">Aucune ville trouvée.</p>}
      {res && res.length > 0 && <div className="city-list">
        {res.map((c) => <button key={`${c.lat},${c.lon}`} className="sheet-btn city-row" onClick={() => { setQ(''); onPick(c) }}>
          <b>{c.name}</b>{c.detail && <small className="muted"> · {c.detail}</small>}
        </button>)}
      </div>}
    </Sheet>
  )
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
