import { supabase } from './supabase'

/** Notifications push (Web Push). Sur iPhone : uniquement quand l'appli est installée sur l'écran d'accueil (iOS 16.4+). */
const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'on' | 'off'

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent)
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

export async function pushState(): Promise<PushState> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || !VAPID) {
    return isIos() && !isStandalone() ? 'needs-install' : 'unsupported'
  }
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.ready
  return (await reg.pushManager.getSubscription()) && Notification.permission === 'granted' ? 'on' : 'off'
}

function keyToBytes(base64: string) {
  const b = atob((base64 + '='.repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(b, (c) => c.charCodeAt(0))
}

async function save(sub: PushSubscription) {
  const { keys } = sub.toJSON() as { keys: { p256dh: string; auth: string } }
  // via une fonction : l'abonnement repasse à ce compte même s'il était à un autre compte sur ce téléphone
  const { error } = await supabase.rpc('save_push_subscription', { endpoint: sub.endpoint, p256dh: keys.p256dh, auth: keys.auth })
  if (error) throw error
}

export async function enablePush() {
  const perm = await Notification.requestPermission()
  if (perm === 'denied') throw new Error('denied')
  if (perm !== 'granted') throw new Error('Tu as fermé la demande : réessaie et choisis « Autoriser ».')
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(VAPID!) }))
  await save(sub)
}

export async function disablePush() {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}

/** À la déconnexion : ce téléphone ne reçoit plus les notifications du compte (l'abonnement reste pour le prochain) */
export async function forgetPushDevice() {
  const sub = await (await navigator.serviceWorker?.ready)?.pushManager.getSubscription()
  if (sub) await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
}

/** Au lancement : ré-enregistre l'abonnement (il peut changer, ou appartenir à un autre compte sur ce téléphone) */
export async function syncPush() {
  if ((await pushState()) !== 'on') return
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription()
  if (sub) await save(sub).catch(() => {})
}

/** Bouton « Tester » : le serveur envoie une notification à ce compte et dit ce qui coince */
export async function testPush(retry = true): Promise<string> {
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.getSubscription()
  if (!sub) return "Ce téléphone n'est pas abonné : coupe puis réactive l'interrupteur."
  try { await save(sub) } catch (e) { return `Impossible d'enregistrer ce téléphone : ${(e as Error).message}` }
  // ce téléphone est-il bien enregistré pour mon compte ? (lecture avec mes droits)
  const { count } = await supabase.from('push_subscriptions').select('endpoint', { count: 'exact', head: true }).eq('endpoint', sub.endpoint)
  if (!count) return "Ce téléphone ne s'enregistre pas pour ton compte (save_push_subscription). Relance push.sql puis security.sql."
  const { data, error } = await supabase.functions.invoke('push', { body: { event: 'test' } })
  if (error) return `Le serveur ne répond pas (${error.message}). La fonction « push » est-elle déployée ?`
  const r = data as { subs: number; sent: number; errors: string[]; vapid: boolean; db_error?: string; user?: string; dead?: string[] }
  if (r.db_error) return `La fonction « push » n'arrive pas à lire la base : ${r.db_error}`
  if (!r.vapid) return 'Il manque les clés VAPID dans les secrets de la fonction « push ».'
  if (!r.subs) return `Aucun appareil enregistré pour ce compte (${r.user?.slice(0, 8) ?? '?'}) alors que ce téléphone est bien enregistré : la fonction « push » ne lit pas la même base (vérifie ses secrets SUPABASE_URL / SERVICE_ROLE).`
  // l'abonnement de ce téléphone est mort (clé VAPID changée, Chrome l'a révoqué) : on en recrée un et on reteste
  if (r.dead?.includes(sub.endpoint)) {
    if (!retry) return "Ce téléphone a été réabonné mais le service push le refuse encore (410). Vérifie que VITE_VAPID_PUBLIC_KEY (Vercel) et VAPID_PUBLIC_KEY (fonction) sont la même clé."
    await sub.unsubscribe().catch(() => {})
    const fresh = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(VAPID!) })
    await save(fresh)
    return testPush(false)
  }
  if (r.sent) return `Notification envoyée à ${r.sent} appareil${r.sent > 1 ? 's' : ''}${r.dead?.length ? ` (${r.dead.length} ancien${r.dead.length > 1 ? 's' : ''} abonnement${r.dead.length > 1 ? 's' : ''} expiré${r.dead.length > 1 ? 's' : ''} supprimé${r.dead.length > 1 ? 's' : ''})` : ''}. Si rien n'arrive, vérifie que Chrome a le droit d'afficher les notifications (réglages Android).`
  if (r.errors.some((e) => e.startsWith('403') || e.startsWith('401'))) return 'Clés VAPID différentes entre l\'appli (Vercel) et la fonction « push » : vérifie VITE_VAPID_PUBLIC_KEY et VAPID_PUBLIC_KEY.'
  if (r.errors.length) return `Envoi refusé : ${r.errors[0]}`
  return `Notification envoyée à ${r.sent} appareil${r.sent > 1 ? 's' : ''}. Si rien n'arrive, vérifie que Chrome a le droit d'afficher les notifications (réglages Android).`
}

/** Appli vraiment à l'écran : visible ET au premier plan. Téléphone verrouillé avec l'appli ouverte, Android la dit
 *  encore « visible » : sans hasFocus(), les messages reçus étaient marqués lus et leurs notifs effacées / jamais affichées. */
export const onScreen = () => document.visibilityState === 'visible' && document.hasFocus()

/** Efface les notifs déjà affichées pour cette page (sinon la pile de messages de la conv continue de grossir).
 *  `at` = date (serveur) du dernier message lu : une notif de ce message arrivée en retard ne s'affichera pas. */
export function clearNotifs(url: string, at?: string) {
  if (!('serviceWorker' in navigator)) return
  const conv = url.startsWith('/c/') ? url.slice(3) : null
  const mine = (n: Notification) => (n.data as { url?: string } | null)?.url === url || (!!conv && n.tag.startsWith(conv))
  // les deux : depuis la page, et en demandant au service worker (getNotifications() côté page peut rendre une liste vide sur Android)
  navigator.serviceWorker.getRegistration().then(async (r) => {
    ;(navigator.serviceWorker.controller ?? r?.active)?.postMessage({ type: 'clear-notifs', url, at })
    const list = await r?.getNotifications()
    list?.forEach((n) => { if (mine(n)) n.close() })
  }).catch(() => {})
}

/** Convs sans message non lu (lues ici ou sur un autre appareil) : leurs notifs de messages n'ont plus lieu d'être */
export function clearReadConvs(convs: string[]) {
  if (!convs.length || !('serviceWorker' in navigator) || !onScreen()) return
  navigator.serviceWorker.getRegistration().then(async (r) => {
    ;(navigator.serviceWorker.controller ?? r?.active)?.postMessage({ type: 'clear-convs', convs })
    const set = new Set(convs.map((c) => `${c}-message`))
    ;(await r?.getNotifications())?.forEach((n) => { if (set.has(n.tag)) n.close() })
  }).catch(() => {})
}

/** Notifs reçues par ce téléphone (notées par le service worker) : pour l'historique des notifications */
export type PhoneLog = { t: number; mid?: number; title: string; shown: boolean; why?: string }
export async function phonePushLog(): Promise<PhoneLog[]> {
  if (!('serviceWorker' in navigator)) return []
  const r = await navigator.serviceWorker.getRegistration()
  const sw = navigator.serviceWorker.controller ?? r?.active
  if (!sw) return []
  return new Promise((resolve) => {
    const ch = new MessageChannel()
    const t = setTimeout(() => resolve([]), 2000)
    ch.port1.onmessage = (e) => { clearTimeout(t); resolve((e.data as PhoneLog[]) ?? []) }
    sw.postMessage({ type: 'push-log' }, [ch.port2])
  })
}
