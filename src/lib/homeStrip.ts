import { useSyncExternalStore } from 'react'

/** Paramètres > Accueil : barre des jours (calendrier) affichée ou non, sur cet appareil */
const KEY = 'home-calendar'
const EVENT = 'home-calendar-change'

export const getHomeCalendar = () => localStorage.getItem(KEY) !== 'off'
export function setHomeCalendar(on: boolean) {
  localStorage.setItem(KEY, on ? 'on' : 'off')
  window.dispatchEvent(new Event(EVENT))
}
const subscribe = (cb: () => void) => {
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) cb() }
  window.addEventListener(EVENT, cb); window.addEventListener('storage', onStorage)
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', onStorage) }
}
export const useHomeCalendar = () => useSyncExternalStore(subscribe, getHomeCalendar)
