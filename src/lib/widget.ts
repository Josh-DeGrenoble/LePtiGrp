import { getAccent, palette, textOn } from './accent'
import { supabase } from './supabase'
import { getTheme } from './theme'
import { getWeatherSettings } from './weather'

/**
 * Widgets Android (dossier android/) : l'appli Android ne peut pas lire les réglages de la page (ville, thème, couleurs).
 * On les lui passe par un lien `intent:` réservé à son nom de paquet, avec un jeton qui ne permet que de lire
 * les événements des 7 prochains jours (supabase/widget.sql). Ni mot de passe, ni session, ni clé de chiffrement.
 */
export const ANDROID_PACKAGE = 'fr.leptigrp.app'
const APP = 'android-app'
const LINKED = 'widget-linked'

/** Au démarrage : la page a-t-elle été ouverte par l'appli Android ? (Chrome l'indique dans le référent) */
export function rememberAndroidApp() {
  try { if (document.referrer.startsWith(`android-app://${ANDROID_PACKAGE}`)) localStorage.setItem(APP, '1') } catch { /* rien */ }
}
export const isAndroidApp = () => { try { return localStorage.getItem(APP) === '1' } catch { return false } }
export const isWidgetLinked = () => { try { return localStorage.getItem(LINKED) === '1' } catch { return false } }

/** Lien qui transmet les réglages (et le jeton, la 1re fois) à l'appli Android */
export function widgetIntent(token: string | null, origin = location.origin) {
  const accent = getAccent(), [c1, c2, c3] = palette(accent), { on, city } = getWeatherSettings()
  const q = new URLSearchParams({ theme: getTheme(), c1, c2, c3, on1: textOn(c1) === '#fff' ? '#ffffff' : '#111111' })
  if (token) q.set('token', token)
  if (on && city) { q.set('lat', String(city.lat)); q.set('lon', String(city.lon)); q.set('city', city.name) }
  const fallback = encodeURIComponent(`${origin}/widget?absent=1`)
  // URLSearchParams code l'espace en « + », qu'Android ne décode pas
  return `intent://link?${q.toString().replace(/\+/g, '%20')}#Intent;scheme=leptigrp;package=${ANDROID_PACKAGE};S.browser_fallback_url=${fallback};end`
}

/** Prépare le lien ; `fresh` = nouveau jeton (1re liaison, ou appli Android réinstallée) */
export async function linkWidget(fresh: boolean) {
  let token: string | null = null
  if (fresh || !isWidgetLinked()) {
    const { data, error } = await supabase.rpc('widget_link')
    if (error) throw error
    token = data as string
  }
  const url = widgetIntent(token)
  try { localStorage.setItem(LINKED, '1') } catch { /* rien */ }
  return url
}
export async function unlinkWidgets() {
  const { error } = await supabase.rpc('widget_unlink')
  if (error) throw error
  try { localStorage.removeItem(LINKED) } catch { /* rien */ }
}
