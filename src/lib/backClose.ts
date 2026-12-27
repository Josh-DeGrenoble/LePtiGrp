import { useEffect, useRef } from 'react'

type CW = { destroy(): void; onclose: (() => void) | null }

/**
 * Pop-up ouverte (feuille, dialogue, visionneuse, menu…) : le retour du téléphone la ferme,
 * au lieu de revenir à la page d'avant ou de quitter l'appli. Échap fait pareil sur ordinateur.
 * CloseWatcher (Chrome/Opera Android) : pas d'entrée d'historique, donc rien à défaire quand on ferme autrement.
 * Pop-ups empilées : le retour ferme la plus récente d'abord.
 */
export function useBackClose(active: boolean, onClose: () => void) {
  const cb = useRef(onClose)
  cb.current = onClose
  useEffect(() => {
    const CW = (window as { CloseWatcher?: new () => CW }).CloseWatcher
    if (!active || !CW) return
    let w: CW | null = null
    // réarmé après chaque retour : si la pop-up reste ouverte (« Fermer sans enregistrer ? » → Annuler), le retour suivant agit encore sur elle
    const arm = () => {
      try { w = new CW() } catch { w = null; return }
      w.onclose = () => { arm(); cb.current() }
    }
    arm()
    return () => { w?.destroy() }
  }, [active])
}
