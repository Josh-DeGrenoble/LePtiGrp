import { appColor, getAccent, textOn } from './accent'
import { getCalColors, kindColor } from './calColors'
import { supabase } from './supabase'
import { getTheme } from './theme'
import { ymdOf } from './tools'
import { getWeatherSettings, hasCity, type WeatherSettings } from './weather'

/**
 * Widgets Android (dossier android/) : l'appli Android ne peut pas lire les réglages de la page (ville, thème, couleurs).
 * On les lui passe par un lien `intent:` réservé à son nom de paquet, avec un jeton qui ne permet que de lire
 * les événements d'une semaine, les anniversaires visibles dans le calendrier, et de lire et cocher les pense-bêtes choisis pour un widget (supabase/widget.sql). Ni mot de passe, ni session, ni clé de chiffrement.
 */
export const ANDROID_PACKAGE = 'fr.leptigrp.app'
const APP = 'android-app'
const TOKEN = 'widget-token'  // « id du compte:jeton »
const GLASS = 'widget-glass'
export type WidgetKind = 'big' | 'day' | 'week' | 'list' | 'meteo'
/** Pense-bête à afficher : dans le widget qu'on ajoute, ou dans un widget déjà posé (son numéro Android) */
export type WidgetList = { id: string; widget?: string }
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

/** Villes au choix dans le widget « Météo détaillée » : les favorites (6 au plus), et la ville affichée si elle n'en est pas */
export function widgetCities({ city, favs }: Pick<WeatherSettings, 'city' | 'favs'>) {
  const list = favs.slice(0, 6)
  return !city || hasCity(list, city) ? list : [city, ...list].slice(0, 6)
}

/** Lien qui transmet le jeton et les réglages à l'appli Android ; `add` = elle propose aussitôt de poser ce widget */
export function widgetIntent(token: string, add?: WidgetKind, origin = location.origin, list?: WidgetList) {
  const accent = getAccent(), c1 = appColor(accent), cal = getCalColors(), c2 = kindColor(cal, 'conv'), c3 = kindColor(cal, 'friends'), c4 = kindColor(cal, 'birthday'), c5 = kindColor(cal, 'holiday'), weather = getWeatherSettings(), { on, city } = weather
  const q = new URLSearchParams({ theme: getTheme(), c1, c2, c3, c4, c5, on1: textOn(c1) === '#fff' ? '#ffffff' : '#111111', glass: getGlass(), token })
  if (add) q.set('add', add)
  if (list) { q.set('list', list.id); if (list.widget) q.set('widget', list.widget) }
  if (on && city) { q.set('lat', String(city.lat)); q.set('lon', String(city.lon)); q.set('city', city.name); q.set('cities', JSON.stringify(widgetCities(weather).map((c) => [c.name, String(c.lat), String(c.lon)]))) }
  const fallback = encodeURIComponent(`${origin}/widget?absent=1`)
  // URLSearchParams code l'espace en « + », qu'Android ne décode pas
  return `intent://link?${q.toString().replace(/\+/g, '%20')}#Intent;scheme=leptigrp;package=${ANDROID_PACKAGE};S.browser_fallback_url=${fallback};end`
}

/** Prépare le lien : reprend le jeton de ce téléphone s'il marche encore pour ce compte, sinon en crée un */
export async function linkWidget(add?: WidgetKind, fresh = false, list?: WidgetList) {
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
  if (list) {
    // le jeton ne lit et ne coche que les pense-bêtes choisis ici
    const { error } = await supabase.rpc('widget_allow_list', { p_token: token, p_list: list.id })
    if (error) throw error
  }
  return widgetIntent(token, add, location.origin, list)
}
export async function unlinkWidgets() {
  const { error } = await supabase.rpc('widget_unlink')
  if (error) throw error
  try { localStorage.removeItem(TOKEN) } catch { /* rien */ }
}
