import { useSyncExternalStore } from 'react'
import { ACCENTS, appColor, getAccent, palette } from './accent'

/**
 * Couleurs du calendrier (Calendrier > Réglages), gardées sur cet appareil.
 * Rien de choisi = couleurs automatiques de palette() : perso, conversations, amis, anniversaires ; jours fériés et fêtes en gris.
 * Le rouge (--danger) reste réservé à « Je ne viens pas ».
 */
export type CalKind = 'solo' | 'conv' | 'friends' | 'birthday' | 'holiday'
export type CalColors = Partial<Record<CalKind, string>> & { convs?: Record<string, string> }
type Ev = { conversation_id: string | null; participants: string[]; birthday?: boolean; is_birthday?: boolean; holiday?: boolean }

const KEY = 'cal-colors'
const EVENT = 'cal-colors-change'

export const calKind = (e: Ev): CalKind => e.holiday ? 'holiday' : e.birthday || e.is_birthday ? 'birthday' : e.conversation_id ? 'conv' : e.participants.length > 1 ? 'friends' : 'solo'

/** Jours fériés et fêtes : gris lisible sur clair et sur sombre */
export const HOLIDAY = '#8b94a3'
/** Couleurs automatiques, selon la couleur de l'appli */
export function defaultCalColors(accent = getAccent()): Record<CalKind, string> {
  const [solo, conv, friends, birthday = appColor('#c0607a')] = palette(accent)
  return { solo, conv, friends, birthday, holiday: HOLIDAY }
}

const ok = (c: unknown): c is string => typeof c === 'string' && ACCENTS.includes(c)
export function parseCalColors(raw: string | null): CalColors {
  try {
    const v = JSON.parse(raw ?? '{}') as CalColors | null
    const out: CalColors = {}
    for (const k of ['solo', 'conv', 'friends', 'birthday', 'holiday'] as const) if (ok(v?.[k])) out[k] = v[k]
    const convs = Object.fromEntries(Object.entries(v?.convs ?? {}).filter(([, c]) => ok(c)))
    if (Object.keys(convs).length) out.convs = convs
    return out
  } catch { return {} }
}
const raw = () => { try { return localStorage.getItem(KEY) } catch { return null } }
export const getCalColors = () => parseCalColors(raw())

/** Couleur affichée d'une catégorie (ou d'une conversation : la sienne, sinon celle de toutes les conversations) */
export function kindColor(c: CalColors, kind: CalKind, conv?: string | null) {
  const own = (conv && c.convs?.[conv]) || c[kind]
  return own ? appColor(own) : defaultCalColors()[kind]
}
/** Un anniversaire garde sa couleur, même dans une conversation qui a la sienne */
export const eventColor = (c: CalColors, e: Ev) => { const k = calKind(e); return kindColor(c, k, k === 'conv' ? e.conversation_id : null) }

/** Change une couleur (null = automatique) : une catégorie, ou une conversation avec `conv` */
export function setCalColor(kind: CalKind, value: string | null, conv?: string) {
  const c = getCalColors()
  if (conv) {
    const convs = { ...c.convs }
    if (value) convs[conv] = value; else delete convs[conv]
    c.convs = convs
  } else if (value) c[kind] = value
  else delete c[kind]
  try { localStorage.setItem(KEY, JSON.stringify(c)) } catch { /* stockage bloqué */ }
  window.dispatchEvent(new Event(EVENT))
}

const subscribe = (cb: () => void) => {
  const onStorage = (e: StorageEvent) => { if (e.key === KEY) cb() }
  window.addEventListener(EVENT, cb); window.addEventListener('storage', onStorage)
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', onStorage) }
}
export const useCalColors = () => parseCalColors(useSyncExternalStore(subscribe, raw))
