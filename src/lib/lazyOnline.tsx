import { createElement, lazy, useEffect, type ComponentType } from 'react'

/** Comme React.lazy, pour un fichier hors précache (vite.config.ts) : hors ligne et jamais ouvert, il n'est pas sur
 *  le téléphone. Au lieu de planter, `onFail` est appelé (message, fermeture) et le prochain affichage réessaie. */
export function lazyOnline<P extends object>(load: () => Promise<{ default: ComponentType<P> }>, onFail: (props: P) => void) {
  const make = () => lazy(() => load().catch(() => ({ default: Failed })))
  function Failed(props: P) {
    useEffect(() => { Current = make(); onFail(props) }, [])  // eslint-disable-line react-hooks/exhaustive-deps
    return null
  }
  let Current = make()
  return function LazyOnline(props: P) { return createElement(Current, props) }
}

export const OFFLINE_PDF = 'Lecteur PDF pas encore téléchargé : réessaie une fois connecté.'
