import { useEffect } from 'react'
import { useLocation, useNavigate, useNavigationType, type NavigateFunction } from 'react-router-dom'
import { IconBack } from './Icons'

// Pile des pages visitées, pour savoir si la page parente est juste derrière dans l'historique
const stack: string[] = []
let backRequested = false
let lastPath = ''
// Dernier état de navigation vu pour chaque page (d'où on venait) : remis quand on y retourne sans l'historique,
// sinon la page parente oublie sa propre page de retour (ex. Sondages -> retour à l'accueil au lieu de la conv)
const lastState = new Map<string, unknown>()
type CW = { destroy(): void; onclose: (() => void) | null }
declare global { interface Window { CloseWatcher?: new () => CW } }

/**
 * Appli ouverte directement sur une page intérieure (notif, lien) : le retour du téléphone doit ramener à l'accueil
 * au lieu de fermer l'appli. À appeler avant le 1er rendu. Un rechargement garde history.state : rien à faire.
 *
 * Piège Chrome Android : une entrée d'historique ajoutée sans geste de l'utilisateur est SAUTÉE par le bouton retour
 * (« history manipulation intervention »). Glisser l'accueil dessous dès l'ouverture ne sert donc à rien.
 * - Chrome/Opera : un CloseWatcher capte le 1er retour (autorisé sans geste) et affiche l'accueil.
 *   Au 1er toucher de l'écran, on glisse l'accueil dans l'historique (geste présent : l'entrée n'est plus sautée).
 * - Autres navigateurs (pas d'intervention) : on glisse l'accueil tout de suite.
 */
export function seedHome() {
  const { pathname, search, hash } = window.location
  if (pathname === '/' || history.state || /^\/(confirmed|confidentialite|add\/\d+|cercle\/\w+)$/.test(pathname)) return
  const deep = pathname + search + hash
  const seed = () => {
    history.replaceState({ usr: null, key: 'home', idx: 0 }, '', '/')
    history.pushState({ usr: null, key: 'deep', idx: 1 }, '', deep)
  }
  if (!window.CloseWatcher) { seed(); stack.push('/'); return }
  let watcher: CW | null = new window.CloseWatcher()
  const stop = () => {
    watcher?.destroy(); watcher = null
    for (const e of ['pointerup', 'keydown'] as const) window.removeEventListener(e, onTouch, true)
  }
  // 1er retour avant tout toucher : on affiche l'accueil (le routeur suit l'adresse via popstate)
  watcher.onclose = () => {
    watcher = null; stop()
    stack.length = 0
    history.replaceState({ usr: null, key: 'home', idx: 0 }, '', '/')
    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
  }
  // 1er toucher : on glisse l'accueil dessous, toujours sur la page d'arrivée (sinon on laisse l'historique tel quel)
  function onTouch(e: Event) {
    // Échap / touche retour : c'est le CloseWatcher qui s'en charge
    if (e instanceof KeyboardEvent && /^(Escape|GoBack|BrowserBack)$/.test(e.key)) return
    stop()
    if (location.pathname + location.search + location.hash !== deep || stack.length !== 1) return
    const st = history.state as { usr?: unknown; key?: string } | null
    history.replaceState({ usr: null, key: 'home', idx: 0 }, '', '/')
    history.pushState({ usr: st?.usr ?? null, key: st?.key ?? 'deep', idx: 1 }, '', deep)
    stack.unshift('/')
  }
  for (const e of ['pointerup', 'keydown'] as const) window.addEventListener(e, onTouch, true)
}

/** Sens de la dernière navigation, pour l'animation d'entrée de page */
export let navDirection: 'forward' | 'back' = 'forward'

export function useTrackHistory() {
  const loc = useLocation()
  const type = useNavigationType()
  // calculé pendant le rendu, avant que la nouvelle page s'affiche
  if (loc.pathname !== lastPath) {
    navDirection = (type === 'POP' && lastPath !== '') || backRequested ? 'back' : 'forward'
    lastPath = loc.pathname
  }
  useEffect(() => {
    backRequested = false
    if (loc.state) lastState.set(loc.pathname, loc.state)
    if (type === 'POP') {
      const i = stack.lastIndexOf(loc.pathname)
      if (i >= 0) stack.length = i + 1; else stack.push(loc.pathname)
    } else if (type === 'REPLACE') stack[Math.max(0, stack.length - 1)] = loc.pathname
    else stack.push(loc.pathname)
  }, [loc.pathname, type, loc.state])
}

/**
 * Bouton retour : remonte toujours à la page parente (`to`) dans la hiérarchie de l'appli.
 * Si la parente est la page précédente, on recule dans l'historique (le geste retour du téléphone reste cohérent),
 * sinon on la remplace pour ne pas empiler de pages.
 */
export function goBack(nav: NavigateFunction, to: string) {
  backRequested = true
  if (stack.length >= 2 && stack[stack.length - 2] === to) nav(-1)
  else nav(to, { replace: true, state: lastState.get(to) })
}

/** Page de retour d'un outil : celle d'où on vient, sinon la conv liée, sinon l'accueil (ouvert par une notif ou un lien) */
export function toolBack(from: string | undefined, conv: string | null | undefined) {
  return from ?? (conv ? `/c/${conv}` : '/')
}

/** `guard` : rend false pour rester sur la page (modifs pas enregistrées) */
export function BackButton({ to, guard }: { to: string; guard?: () => Promise<boolean> }) {
  const nav = useNavigate()
  const back = async () => { if (!guard || await guard()) goBack(nav, to) }
  return <button className="icon-btn" onClick={back} aria-label="Retour"><IconBack /></button>
}
