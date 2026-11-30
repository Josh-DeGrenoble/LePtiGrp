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
    try { w = new CW() } catch { return }
    w.onclose = () => { w = null; cb.current() }
    return () => { w?.destroy() }
  }, [active])
}
