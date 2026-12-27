import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { SGroup, SRow } from '../components/SettingsRow'
import { Sheet } from '../components/Sheet'
import { IconCheck, IconClose, IconPinMap, IconSearch, IconStar, IconSun } from '../components/Icons'
import { cityKey, forgetCity, getWeatherSettings, otherCities, pickCity, searchCities, setWeatherSettings, toggleFav, type City } from '../lib/weather'
import { useOnline } from '../lib/network'

/** Réglages de la météo (sur cet appareil) : interrupteur, ville affichée, favorites et villes déjà choisies */
export default function WeatherSettingsPage() {
  const st = useLocation().state as { from?: string } | null
  const [s, setS] = useState(getWeatherSettings)
  const [picking, setPicking] = useState(false)
  const save = (next: typeof s) => { setS(next); setWeatherSettings(next) }
  const others = otherCities(s)
  const row = (c: City, fav: boolean) => {
    const on = !!s.city && cityKey(s.city) === cityKey(c)
    return <div key={cityKey(c)} className="srow wx-city">
      <button className="wx-city-pick" aria-pressed={on} onClick={() => save(pickCity(s, c))}>
        <span className="srow-icon">{on ? <IconCheck /> : <IconPinMap />}</span>
        <span className="srow-text"><span>{c.name}</span>{c.detail && <small>{c.detail}</small>}</span>
      </button>
      {!fav && !on && <button className="srow-btn icon muted" aria-label={`Oublier ${c.name}`} onClick={() => save(forgetCity(s, c))}><IconClose /></button>}
      <button className="srow-btn icon" aria-pressed={fav} aria-label={fav ? `Retirer ${c.name} des favoris` : `Mettre ${c.name} en favori`} onClick={() => save(toggleFav(s, c))}><IconStar size={22} filled={fav} /></button>
    </div>
  }
  return (
    <Screen header={<><BackButton to={st?.from ?? '/calendar/settings'} /><h1>Réglages météo</h1><span className="icon-btn" /></>}>
      <div className="settings-page">
        <SGroup note="Sur les 7 premiers jours de l'accueil et dans le calendrier.">
          <label className="srow toggle-row">
            <span className="srow-icon"><IconSun /></span>
            <span className="srow-text">Afficher la météo</span>
            <input type="checkbox" checked={s.on} onChange={(e) => save({ ...s, on: e.target.checked })} />
            <span className="toggle" />
          </label>
        </SGroup>
        {s.on && <>
          <SGroup><SRow icon={<IconSearch size={20} />} label="Chercher une ville" onClick={() => setPicking(true)} /></SGroup>
          {s.favs.length > 0 && <SGroup title="Villes favorites" note="Aussi en haut de la page Météo, pour passer de l'une à l'autre.">{s.favs.map((c) => row(c, true))}</SGroup>}
          {others.length > 0 && <SGroup title="Villes déjà choisies" note="Touche une ville pour l'afficher, l'étoile pour la mettre en favori.">{others.map((c) => row(c, false))}</SGroup>}
        </>}
      </div>
      <CityPicker open={picking} onClose={() => setPicking(false)} onPick={(c) => { save(pickCity(s, c)); setPicking(false) }} />
    </Screen>
  )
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
