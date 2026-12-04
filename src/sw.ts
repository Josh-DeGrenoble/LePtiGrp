/// <reference lib="webworker" />
// Service worker : appli disponible hors-ligne + réception des notifications push
import { logoPng, seasonOf } from './lib/season'
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { clientsClaim } from 'workbox-core'
import { ready, local, openMessage, sigOk } from './lib/crypto/core'

declare let self: ServiceWorkerGlobalScope

self.skipWaiting()
clientsClaim()
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')))

// Photos de profil et de groupe (Supabase Storage, bucket public « avatars ») : gardées sur le téléphone pour
// s'afficher hors ligne et sans attendre. Chaque envoi a une adresse unique : une image en cache ne change jamais.
const AVATARS = 'avatars-v1'
const AVATARS_MAX = 300
async function trimAvatars(cache: Cache) {
  const keys = await cache.keys()
  for (const k of keys.slice(0, Math.max(0, keys.length - AVATARS_MAX))) await cache.delete(k)
}
registerRoute(({ url, request }) => request.method === 'GET' && url.pathname.includes('/storage/v1/object/public/avatars/'), async ({ request, event }) => {
  const cache = await caches.open(AVATARS)
  const hit = await cache.match(request.url)
  if (hit) return hit
  // En mode CORS (Supabase l'autorise) : réponse lisible, pas « opaque » (une réponse opaque pèse ~7 Mo dans le quota)
  const res = await fetch(request.url, { mode: 'cors', credentials: 'omit' })
  if (res.ok) (event as ExtendableEvent | undefined)?.waitUntil(cache.put(request.url, res.clone()).then(() => trimAvatars(cache)).catch(() => {}))
  return res
})

type Payload = { title: string; body: string; url: string; tag: string
  /** conv et date (serveur) du message : pas de notif s'il a déjà été lu dans l'appli */
  conv?: string; at?: string
  e2ee?: { c: string; e: number; id: string; ct: string; a: string; prefix: string } }

/** Déchiffre le message reçu avec les clés gardées sur le téléphone ; sinon texte neutre du serveur */
async function decryptBody(d: Payload) {
  const x = d.e2ee
  if (!x) return d.body
  try {
    await ready()
    const key = await local.epochKey(x.c, x.e)
    if (!key) return d.body
    const m = openMessage(key, x.c, x.e, x.id, x.ct)
    if (!m || m.body.u !== x.a) return d.body
    const pins = await local.pins()
    if (!pins[x.a]?.signs.some((s) => sigOk(m.sig, m.signed, s))) return d.body
    const t = x.prefix + (m.body.p ? '📷 Photo' + (m.body.t ? ' : ' + m.body.t : '') : m.body.t)
    return t.length > 120 ? t.slice(0, 119) + '…' : t
  } catch { return d.body }
}

// Lu jusqu'à quand, par conv (envoyé par l'appli quand elle affiche les messages) : gardé dans le cache du
// service worker, qui peut être arrêté et relancé entre deux notifs
const READ = 'notif-read-v1'
const readKey = (conv: string) => `/__read/${conv}`
async function readUpTo(conv: string) {
  try { const r = await (await caches.open(READ)).match(readKey(conv)); return r ? Date.parse(await r.text()) || 0 : 0 } catch { return 0 }
}
async function setRead(conv: string, at: string) {
  try {
    if (Date.parse(at) <= await readUpTo(conv)) return
    await (await caches.open(READ)).put(readKey(conv), new Response(at))
  } catch { /* cache indisponible */ }
}
const closeWhere = async (keep: (n: Notification) => boolean) =>
  (await self.registration.getNotifications()).forEach((n) => { if (!keep(n)) n.close() })

self.addEventListener('push', (event) => {
  const data = event.data?.json() as Payload | undefined
  if (!data) return
  event.waitUntil((async () => {
    // Pas de notif si la conversation est déjà ouverte à l'écran
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (wins.some((w) => w.visibilityState === 'visible' && new URL(w.url).pathname === data.url)) return
    // Notif arrivée en retard (téléphone en veille) pour un message déjà lu dans l'appli : on ne l'affiche pas
    if (data.conv && data.at && Date.parse(data.at) <= await readUpTo(data.conv)) return
    // Même conversation = même tag : la nouvelle notif remplace l'ancienne. Sans renotify, Android la remplace
    // en silence (ni son ni vibration) : on croyait ne recevoir que la 1re. On empile aussi les derniers messages.
    const body = await decryptBody(data)
    const stack = data.tag && data.url.startsWith('/c/')
    const prev = stack ? (await self.registration.getNotifications({ tag: data.tag }))[0]?.data as { lines?: string[]; n?: number } | undefined : undefined
    const lines = [...(prev?.lines ?? []), body].slice(-6)
    const n = (prev?.n ?? 0) + 1
    await self.registration.showNotification(n > 1 ? `${data.title} · ${n} messages` : data.title, {
      body: lines.join('\n'), tag: data.tag, renotify: !!data.tag, data: { url: data.url, lines, n },
      icon: logoPng(seasonOf()), badge: '/badge-v1.png',
    } as NotificationOptions)
  })())
})

// Messages de l'appli : conv ouverte / lue (on efface ses notifs et on retient jusqu'où elle est lue),
// ou liste des convs sans non-lus (lues ailleurs, sur un autre appareil : leurs notifs de messages partent)
self.addEventListener('message', (event) => {
  const d = event.data as { type?: string; url?: string; conv?: string; at?: string; convs?: string[] } | undefined
  if (d?.type === 'clear-notifs' && d.url) {
    const url = d.url
    const conv = url.startsWith('/c/') ? url.slice(3) : null
    event.waitUntil(Promise.all([
      conv && d.at ? setRead(conv, d.at) : null,
      closeWhere((n) => !((n.data as { url?: string } | null)?.url === url || (!!conv && n.tag.startsWith(conv)))),
    ]))
  } else if (d?.type === 'clear-convs' && d.convs?.length) {
    const tags = new Set(d.convs.map((c) => `${c}-message`))
    event.waitUntil(closeWhere((n) => !tags.has(n.tag)))
  }
})

// Abonnement renouvelé par le navigateur : on se réabonne tout de suite (l'appli l'enregistre pour le compte à son ouverture)
self.addEventListener('pushsubscriptionchange', (event) => {
  const e = event as Event & { oldSubscription?: PushSubscription | null; waitUntil: (p: Promise<unknown>) => void }
  const key = e.oldSubscription?.options.applicationServerKey
  if (!key) return
  e.waitUntil(self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }).catch(() => {}))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data as { url?: string })?.url ?? '/'
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const win = wins[0]
    // Appli déjà ouverte : elle change de page elle-même (historique gardé, retour = page d'avant, pas de rechargement)
    if (win) {
      try { await win.focus(); win.postMessage({ type: 'open', url }); return } catch { /* essai suivant */ }
      // navigate() échoue sur une fenêtre pas encore contrôlée par ce service worker : on ouvre alors l'appli à la bonne page
      try { await win.navigate(url); return } catch { /* on ouvre ci-dessous */ }
    }
    await self.clients.openWindow(url)
  })())
})
