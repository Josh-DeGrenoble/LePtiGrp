/// <reference lib="webworker" />
// Service worker : appli disponible hors-ligne + réception des notifications push
import { logoPng, seasonOf } from './lib/season'
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { clientsClaim } from 'workbox-core'
import { ready, local, openPush, type Body, type PushCipher } from './lib/crypto/core'
import { fileLabel } from './lib/format'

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

// Fichiers de l'appli sortis du précache (vite.config.ts, globIgnores) : téléchargés à la 1re utilisation puis gardés.
// Nom avec empreinte (hash) : un fichier en cache ne change jamais ; les anciennes versions sont effacées au-delà de LAZY_MAX.
const LAZY = 'lazy-v1'
const LAZY_MAX = 12
const LAZY_FILE = /^\/assets\/(PdfViewer-|pdf\.worker|jsQR-|emojis-fr-|vendor-video-)[^/]*\.m?js$/
registerRoute(({ url, request }) => request.method === 'GET' && url.origin === self.location.origin && LAZY_FILE.test(url.pathname), async ({ request, event }) => {
  const cache = await caches.open(LAZY)
  const hit = await cache.match(request.url)
  if (hit) return hit
  const res = await fetch(request)
  if (res.ok) (event as ExtendableEvent | undefined)?.waitUntil(cache.put(request.url, res.clone()).then(async () => {
    const keys = await cache.keys()
    for (const k of keys.slice(0, Math.max(0, keys.length - LAZY_MAX))) await cache.delete(k)
  }).catch(() => {}))
  return res
})

type Payload = { title: string; body: string; url: string; tag: string
  /** conv et date (serveur) du message : pas de notif s'il a déjà été lu dans l'appli */
  conv?: string; at?: string
  /** numéro du message (historique des notifs reçues) */
  mid?: number
  /** message supprimé : on remplace sa ligne dans la notif déjà affichée (rien de nouveau à montrer) */
  deleted?: boolean
  /** message annulé pendant l'envoi (cancel.sql) : sa ligne est retirée, la notif fermée s'il n'en reste aucune */
  erase?: boolean
  e2ee?: PushCipher }

/** Texte de la notif pour un message déchiffré */
function bodyText(b: Body) {
  const kind = b.p ? (b.p.v ? '🎬 Vidéo' : '📷 Photo') : b.f ? fileLabel(b.f) : ''
  return kind ? kind + (b.t ? ' : ' + b.t : '') : b.t
}
/** Déchiffre le message reçu ; sinon texte neutre du serveur, avec la raison (historique des notifs) */
async function decryptBody(d: Payload): Promise<{ text: string; why?: string }> {
  const x = d.e2ee
  if (!x) return { text: d.body }
  try {
    await ready()
    const [key, me, pins] = await Promise.all([local.epochKey(x.c, x.e), local.identity(), local.pins()])
    const r = openPush(x, key, me, pins[x.a]?.signs ?? [])
    if ('why' in r) return { text: d.body, why: `sans texte : ${r.why}` }
    const t = x.prefix + bodyText(r.body)
    return { text: t.length > 120 ? t.slice(0, 119) + '…' : t }
  } catch (e) { return { text: d.body, why: `sans texte : ${String((e as Error)?.message ?? e).slice(0, 60)}` } }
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
/** Ferme les notifs qui ne passent pas `keep` ; renvoie combien ont été fermées (historique des notifs) */
const closeWhere = async (keep: (n: Notification) => boolean) => {
  let k = 0
  ;(await self.registration.getNotifications()).forEach((n) => { if (!keep(n)) { n.close(); k++ } })
  return k
}

// Historique des notifs reçues par ce téléphone (Paramètres > Notifications > Historique) : 40 dernières
const PLOG = 'push-log-v1'
type PhoneLog = { t: number; mid?: number; title: string; shown: boolean; why?: string }
async function phoneLog(e: PhoneLog) {
  try {
    const c = await caches.open(PLOG)
    const r = await c.match('/__push-log')
    const list = r ? (await r.json() as PhoneLog[]) : []
    await c.put('/__push-log', new Response(JSON.stringify([...list, e].slice(-40))))
  } catch { /* cache indisponible */ }
}

// iPhone / Mac (Safari) : chaque push DOIT afficher une notif, sinon Safari coupe l'abonnement au bout de
// quelques fois (plus aucune notif ensuite). Quand on n'a rien à montrer, on en affiche une muette qu'on ferme aussitôt.
const ua = self.navigator.userAgent
const apple = /iPhone|iPad|iPod|Macintosh/.test(ua) && !/Chrome|Chromium|CriOS|Edg|Firefox|FxiOS|Android/.test(ua)
async function skip(data: Payload, why: string) {
  await phoneLog({ t: Date.now(), mid: data.mid, title: data.title, shown: false, why })
  if (!apple) return
  const tag = `silent-${Date.now()}`
  await self.registration.showNotification(data.title, { body: '', tag, silent: true } as NotificationOptions)
  ;(await self.registration.getNotifications({ tag })).forEach((n) => n.close())
}
const withTimeout = <T,>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p, new Promise<T>((r) => setTimeout(() => r(fallback), ms))])

self.addEventListener('push', (event) => {
  let data: Payload | undefined
  try { data = event.data?.json() as Payload | undefined } catch { data = undefined }
  if (!data) data = { title: 'LePtiGrp', body: event.data?.text() || 'Nouvelle notification', url: '/', tag: '' }
  const d = data
  if (d.deleted) { event.waitUntil(eraseLine(d)); return }
  event.waitUntil((async () => {
    try {
      // Pas de notif si la conversation est à l'écran. « focused » en plus : téléphone verrouillé avec l'appli
      // ouverte, Android peut encore la dire « visible » et on perdait la notif.
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      if (wins.some((w) => w.visibilityState === 'visible' && w.focused && new URL(w.url).pathname === d.url)) return await skip(d, 'conv ouverte à l\'écran')
      // Notif arrivée en retard (téléphone en veille) pour un message déjà lu dans l'appli : on ne l'affiche pas
      if (d.conv && d.at && Date.parse(d.at) <= await readUpTo(d.conv)) return await skip(d, 'message déjà lu')
      // Même conversation = même tag : la nouvelle notif remplace l'ancienne. Sans renotify, Android la remplace
      // en silence (ni son ni vibration) : on croyait ne recevoir que la 1re. On empile aussi les derniers messages.
      // Déchiffrement limité à 4 s : au-delà, texte neutre plutôt que pas de notif du tout
      const { text: body, why } = await withTimeout(decryptBody(d), 4000, { text: d.body, why: 'sans texte : déchiffrement trop long' })
      const stack = d.tag && d.url.startsWith('/c/')
      const prev = stack ? (await self.registration.getNotifications({ tag: d.tag }))[0]?.data as { lines?: string[]; mids?: (number | null)[]; n?: number } | undefined : undefined
      const lines = [...(prev?.lines ?? []), body].slice(-6)
      // numéro du message de chaque ligne : pour la remplacer s'il est supprimé
      const mids = [...(prev?.mids ?? (prev?.lines ?? []).map(() => null)), d.mid ?? null].slice(-6)
      const n = (prev?.n ?? 0) + 1
      await self.registration.showNotification(n > 1 ? `${d.title} · ${n} messages` : d.title, {
        body: lines.join('\n'), tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url, lines, mids, n },
        icon: logoPng(seasonOf()), badge: '/badge-v1.png',
      } as NotificationOptions)
      await phoneLog({ t: Date.now(), mid: d.mid, title: d.title, shown: true, ...(why ? { why } : {}) })
    } catch (e) {
      // quoi qu'il arrive, une notif s'affiche (texte neutre du serveur)
      await self.registration.showNotification(d.title, { body: d.body, tag: d.tag || undefined, data: { url: d.url }, icon: logoPng(seasonOf()) } as NotificationOptions).catch(() => {})
      await phoneLog({ t: Date.now(), mid: d.mid, title: d.title, shown: true, why: `secours : ${String((e as Error)?.message ?? e).slice(0, 60)}` })
    }
  })())
})

/** Message supprimé : sa ligne devient « 🚫 Message supprimé » dans la notif encore affichée, sans son ni vibration */
async function eraseLine(d: Payload) {
  try {
    for (const n of await self.registration.getNotifications()) {
      const data = n.data as { url?: string; lines?: string[]; mids?: (number | null)[]; n?: number } | null
      const i = data?.mids?.indexOf(d.mid ?? -1) ?? -1
      if (!data?.lines || i < 0) continue
      if (d.erase) {
        const lines = data.lines.filter((_, j) => j !== i)
        const mids = data.mids!.filter((_, j) => j !== i)
        const left = Math.max(0, (data.n ?? data.lines.length) - 1)
        if (!lines.length || !left) {
          n.close()
          await skip({ ...d, title: 'Message annulé' }, 'notif retirée')
          return
        }
        const base = n.title.replace(/ · \d+ messages$/, '')
        await self.registration.showNotification(left > 1 ? `${base} · ${left} messages` : base, {
          body: lines.join('\n'), tag: n.tag || undefined, renotify: false, silent: true, data: { ...data, lines, mids, n: left },
          icon: logoPng(seasonOf()), badge: '/badge-v1.png',
        } as NotificationOptions)
        return await phoneLog({ t: Date.now(), mid: d.mid, title: 'Message annulé', shown: true, why: 'ligne retirée' })
      }
      const lines = data.lines.map((l, j) => (j === i ? d.body : l))
      await self.registration.showNotification(n.title, {
        body: lines.join('\n'), tag: n.tag || undefined, renotify: false, silent: true, data: { ...data, lines },
        icon: logoPng(seasonOf()), badge: '/badge-v1.png',
      } as NotificationOptions)
      return await phoneLog({ t: Date.now(), mid: d.mid, title: 'Message supprimé', shown: true, why: 'ligne remplacée' })
    }
    await skip({ ...d, title: d.erase ? 'Message annulé' : 'Message supprimé' }, 'notif déjà fermée')
  } catch { /* rien */ }
}

// Messages de l'appli : conv ouverte / lue (on efface ses notifs et on retient jusqu'où elle est lue),
// ou liste des convs sans non-lus (lues ailleurs, sur un autre appareil : leurs notifs de messages partent)
self.addEventListener('message', (event) => {
  const d = event.data as { type?: string; url?: string; conv?: string; at?: string; convs?: string[] } | undefined
  if (d?.type === 'clear-notifs' && d.url) {
    const url = d.url
    const conv = url.startsWith('/c/') ? url.slice(3) : null
    event.waitUntil(Promise.all([
      conv && d.at ? setRead(conv, d.at) : null,
      closeWhere((n) => !((n.data as { url?: string } | null)?.url === url || (!!conv && n.tag.startsWith(conv))))
        .then((k) => k && phoneLog({ t: Date.now(), title: `${k} notif${k > 1 ? 's' : ''} effacée${k > 1 ? 's' : ''}`, shown: false, why: 'conv ouverte dans l\'appli' })),
    ]))
  } else if (d?.type === 'push-log') {
    // l'appli demande l'historique des notifs reçues par ce téléphone
    const port = event.ports[0]
    event.waitUntil(caches.open(PLOG).then((c) => c.match('/__push-log')).then((r) => r ? r.json() : []).catch(() => [])
      .then((list) => port?.postMessage(list)))
  } else if (d?.type === 'clear-convs' && d.convs?.length) {
    const tags = new Set(d.convs.map((c) => `${c}-message`))
    event.waitUntil(closeWhere((n) => !tags.has(n.tag))
      .then((k) => k && phoneLog({ t: Date.now(), title: `${k} notif${k > 1 ? 's' : ''} effacée${k > 1 ? 's' : ''}`, shown: false, why: 'convs déjà lues (liste des discussions)' })))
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
