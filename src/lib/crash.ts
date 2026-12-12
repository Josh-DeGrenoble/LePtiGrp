import { supabase } from './supabase'
import { readCache, writeCache } from './network'

/**
 * Plantages remontés automatiquement (table crash_reports, vue dans /admin).
 * Jamais de contenu de message : texte de l'erreur, pile, page (sans les paramètres), version, téléphone.
 * Sans réseau : gardés (10 max) et envoyés au prochain lancement.
 */
export type CrashSource = 'boundary' | 'js' | 'promise' | 'offline' | 'media'
type Crash = { message: string; stack: string | null; page: string; version: string; device: string; source: CrashSource }

const KEY = 'cache:crash-outbox'
const seen = new Set<string>()
// Bruit connu, sans intérêt : coupures réseau, extensions, ResizeObserver
const NOISE = /ResizeObserver loop|Failed to fetch|NetworkError|Load failed|network|AbortError|The user aborted|Script error\.?$/i

const version = () => { const b = __BUILD__; return `${b.pr ? `PR #${b.pr}` : b.env} · ${b.sha}` }
const device = () => navigator.userAgent.replace(/\s*\(KHTML, like Gecko\)/, '').slice(0, 300)
const page = () => location.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, ':id').slice(0, 200)

export function reportCrash(err: unknown, source: CrashSource = 'js') {
  const e = err instanceof Error ? err : new Error(typeof err === 'string' ? err : JSON.stringify(err ?? 'inconnue'))
  const message = (e.message || e.name || 'Erreur').slice(0, 500)
  if (source !== 'offline' && source !== 'media' && NOISE.test(message)) return
  const sig = `${source}|${message}`
  if (seen.has(sig)) return  // une seule fois par lancement
  seen.add(sig)
  const c: Crash = { message, stack: e.stack?.slice(0, 4000) ?? null, page: page(), version: version(), device: device(), source }
  const queue = [...readCache<Crash[]>(KEY, []), c].slice(-10)
  writeCache(KEY, queue)
  flushCrashes()
}

let flushing = false
export async function flushCrashes() {
  if (flushing || !navigator.onLine) return
  const queue = readCache<Crash[]>(KEY, [])
  if (!queue.length) return
  flushing = true
  try {
    const { data } = await supabase.auth.getSession()
    if (!data.session) return  // pas connecté : on réessaiera plus tard
    const { error } = await supabase.from('crash_reports').insert(queue)
    // table absente (SQL pas lancé) ou refus : on n'insiste pas
    if (!error || !/fetch|network|Failed|timeout/i.test(error.message)) writeCache(KEY, [])
  } catch { /* réseau : on garde pour la prochaine fois */ } finally { flushing = false }
}

/** À appeler une fois au lancement */
export function startCrashReports() {
  window.addEventListener('error', (ev) => reportCrash(ev.error ?? ev.message, 'js'))
  window.addEventListener('unhandledrejection', (ev) => reportCrash(ev.reason, 'promise'))
  window.addEventListener('online', () => flushCrashes())
  setTimeout(flushCrashes, 5000)
}

/** Message simple pour l'utilisateur ; le texte technique reste dans « Détails » (et part dans /admin) */
export function friendlyError(e: Error) {
  const m = e.message || ''
  if (/dynamically imported module|Importing a module script failed|Loading chunk/i.test(m))
    return { text: "Une nouvelle version de l'appli est arrivée.", reload: true }
  if (/fetch|network|Load failed|timeout/i.test(m)) return { text: 'Le réseau a coupé pendant le chargement.', reload: false }
  if (/decrypt|déchiffr|signature|sodium/i.test(m)) return { text: "Un message n'a pas pu être déchiffré sur ce téléphone.", reload: false }
  return { text: 'Cette page a rencontré un problème. Il a été signalé automatiquement.', reload: false }
}
