import { IconLock } from './Icons'
import { notify } from './Dialog'

/** Outil partagé ouvert sans réseau et jamais chargé sur ce téléphone : rien à montrer */
export function OfflineLocked() {
  return <div className="offline-locked fade-in">
    <IconLock size={28} />
    <p><b>Pas de réseau</b></p>
    <p className="muted">Pas encore enregistré sur ce téléphone : ouvre-le une fois avec du réseau pour pouvoir le consulter hors ligne.</p>
  </div>
}

/** Outil partagé hors ligne : on montre la dernière version gardée sur le téléphone, sans pouvoir la modifier */
export function OfflineBanner() {
  return <div className="offline-banner fade-in" role="status">
    <IconLock size={16} />
    <span><b>Hors ligne · lecture seule</b><small>Dernière version enregistrée sur ce téléphone. Reconnecte-toi pour modifier.</small></span>
  </div>
}

/** Action refusée sur un outil partagé hors ligne */
export const offlineRefused = () => notify('Pas de réseau : élément partagé en lecture seule. Reconnecte-toi pour le modifier.')
