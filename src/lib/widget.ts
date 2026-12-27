import { appColor, getAccent, textOn } from './accent'
import { getCalColors, kindColor } from './calColors'
import { supabase } from './supabase'
import { getTheme } from './theme'
import { ymdOf } from './tools'
import { getWeatherSettings } from './weather'

/**
 * Widgets Android (dossier android/) : l'appli Android ne peut pas lire les réglages de la page (ville, thème, couleurs).
 * On les lui passe par un lien `intent:` réservé à son nom de paquet, avec un jeton qui ne permet que de lire
 * les événements des 7 prochains jours (supabase/widget.sql). Ni mot de passe, ni session, ni clé de chiffrement.
 */
export const ANDROID_PACKAGE = 'fr.leptigrp.app'
const APP = 'android-app'
const TOKEN = 'widget-token'  // « id du compte:jeton »
const GLASS = 'widget-glass'
export type WidgetKind = 'big' | 'day' | 'week'
/** Fond des widgets : celui du thème (plein), ou noir / blanc à moitié transparent */
export const GLASSES = ['theme', 'black', 'white'] as const
export type Glass = typeof GLASSES[number]
export const getGlass = (): Glass => { try { return GLASSES.find((g) => g === localStorage.getItem(GLASS)) ?? 'theme' } catch { return 'theme' } }
export const setGlass = (g: Glass) => { try { localStorage.setItem(GLASS, g) } catch { /* rien */ } }

/** Au démarrage : la page a-t-elle été ouverte par l'appli Android ? (Chrome l'indique dans le référent) */
export function rememberAndroidApp() {
  try { if (document.referrer.startsWith(`android-app://${ANDROID_PACKAGE}`)) localStorage.setItem(APP, '1') } catch { /* rien */ }
}
export const isAndroidApp = () => { try { return localStorage.getItem(APP) === '1' } catch { return false } }
const saved = () => { try { return localStorage.getItem(TOKEN)?.split(':') ?? [] } catch { return [] } }
export const isWidgetLinked = () => saved().length === 2

/** Lien qui transmet le jeton et les réglages à l'appli Android ; `add` = elle propose aussitôt de poser ce widget */
export function widgetIntent(token: string, add?: WidgetKind, origin = location.origin) {
  const accent = getAccent(), c1 = appColor(accent), cal = getCalColors(), c2 = kindColor(cal, 'conv'), c3 = kindColor(cal, 'friends'), { on, city } = getWeatherSettings()
  const q = new URLSearchParams({ theme: getTheme(), c1, c2, c3, on1: textOn(c1) === '#fff' ? '#ffffff' : '#111111', glass: getGlass(), token })
  if (add) q.set('add', add)
  if (on && city) { q.set('lat', String(city.lat)); q.set('lon', String(city.lon)); q.set('city', city.name) }
  const fallback = encodeURIComponent(`${origin}/widget?absent=1`)
  // URLSearchParams code l'espace en « + », qu'Android ne décode pas
  return `intent://link?${q.toString().replace(/\+/g, '%20')}#Intent;scheme=leptigrp;package=${ANDROID_PACKAGE};S.browser_fallback_url=${fallback};end`
}

/** Prépare le lien : reprend le jeton de ce téléphone s'il marche encore pour ce compte, sinon en crée un */
export async function linkWidget(add?: WidgetKind, fresh = false) {
  const uid = (await supabase.auth.getSession()).data.session?.user.id
  if (!uid) throw new Error('Connexion nécessaire')
  const [owner, old] = saved()
  let token = !fresh && owner === uid ? old : undefined
  if (token) {
    const { data, error } = await supabase.rpc('widget_events', { p_token: token, p_from: ymdOf(new Date()) })
    if (error) throw error
    if (!(data as { linked: boolean }).linked) token = undefined
  }
  if (!token) {
    const { data, error } = await supabase.rpc('widget_link')
    if (error) throw error
    token = data as string
    try { localStorage.setItem(TOKEN, `${uid}:${token}`) } catch { /* rien */ }
  }
  return widgetIntent(token, add)
}
export async function unlinkWidgets() {
  const { error } = await supabase.rpc('widget_unlink')
  if (error) throw error
  try { localStorage.removeItem(TOKEN) } catch { /* rien */ }
}
