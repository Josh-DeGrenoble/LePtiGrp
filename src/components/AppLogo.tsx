import { useEffect, useState } from 'react'
import { currentSeason, logoUrl } from '../lib/season'

/** Logo de l'appli, version de saison si c'est la période (Noël, Halloween…) */
export function AppLogo({ size = 28, className }: { size?: number; className?: string }) {
  const [s, setS] = useState(currentSeason)
  useEffect(() => {
    const up = () => setS(currentSeason())
    window.addEventListener('season-logo', up)
    document.addEventListener('visibilitychange', up)  // passage à minuit appli ouverte
    return () => { window.removeEventListener('season-logo', up); document.removeEventListener('visibilitychange', up) }
  }, [])
  return <img src={logoUrl(s)} alt="" width={size} height={size} className={className} draggable={false} />
}

/** Écran d'attente : logo + nom */
export function Splash() {
  return <div className="splash"><div><AppLogo size={88} className="splash-logo" /><div>LePtiGrp</div></div></div>
}
