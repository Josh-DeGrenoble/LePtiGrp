/// <reference lib="webworker" />
// Service worker : appli disponible hors-ligne + réception des notifications push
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

type Payload = { title: string; body: string; url: string; tag: string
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

self.addEventListener('push', (event) => {
  const data = event.data?.json() as Payload | undefined
  if (!data) return
  event.waitUntil((async () => {
    // Pas de notif si la conversation est déjà ouverte à l'écran
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (wins.some((w) => w.visibilityState === 'visible' && new URL(w.url).pathname === data.url)) return
    // Même conversation = même tag : la nouvelle notif remplace l'ancienne. Sans renotify, Android la remplace
    // en silence (ni son ni vibration) : on croyait ne recevoir que la 1re. On empile aussi les derniers messages.
    const body = await decryptBody(data)
    const stack = data.tag && data.url.startsWith('/c/')
    const prev = stack ? (await self.registration.getNotifications({ tag: data.tag }))[0]?.data as { lines?: string[]; n?: number } | undefined : undefined
    const lines = [...(prev?.lines ?? []), body].slice(-6)
    const n = (prev?.n ?? 0) + 1
    await self.registration.showNotification(n > 1 ? `${data.title} · ${n} messages` : data.title, {
      body: lines.join('\n'), tag: data.tag, renotify: !!data.tag, data: { url: data.url, lines, n },
      icon: '/icon-v3-192.png', badge: '/badge-v1.png',
    } as NotificationOptions)
  })())
})

// L'appli ouvre une conv : on efface ses notifs ici (plus fiable que getNotifications() côté page sur Android)
self.addEventListener('message', (event) => {
  const d = event.data as { type?: string; url?: string } | undefined
  if (d?.type !== 'clear-notifs' || !d.url) return
  const conv = d.url.startsWith('/c/') ? d.url.slice(3) : null
  event.waitUntil(self.registration.getNotifications().then((list) => list.forEach((n) => {
    if ((n.data as { url?: string } | null)?.url === d.url || (conv && n.tag.startsWith(conv))) n.close()
  })))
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
