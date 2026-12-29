/// <reference lib="webworker" />
// Service worker : appli disponible hors-ligne + réception des notifications push
import { MAX_TEXT } from './lib/longText'
import { logoPng, seasonOf } from './lib/season'
import { addPlugins, precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { clientsClaim } from 'workbox-core'
import { ready, local, openPush, sealReply, type Body, type PushCipher } from './lib/crypto/core'
import { fileLabel } from './lib/format'
import { colorOf, initialsOf } from './lib/avatarColor'
import { setBadge } from './lib/badge'
import { saveNotifReply } from './lib/notifReplies'

declare let self: ServiceWorkerGlobalScope

self.skipWaiting()
clientsClaim()
cleanupOutdatedCaches()
// Mise à jour reçue pile pendant une mise en ligne : l'hébergeur a pu répondre index.html à la place d'un nouveau fichier
// (27/12 : gardé en cache, l'appli restait bloquée sur le logo à chaque ouverture). Un tel fichier n'est jamais enregistré
// (l'ancienne version reste en place, nouvel essai plus tard) et, s'il est déjà en cache, il est ignoré et retéléchargé.
const swapped = (req: Request, res: Response) =>
  !/(\/|\.html)$/.test(new URL(req.url).pathname) && (res.headers.get('content-type') ?? '').includes('text/html')
addPlugins([{
  cacheWillUpdate: async ({ request, response }) => (response.status === 200 && !swapped(request, response) ? response : null),
  cachedResponseWillBeUsed: async ({ request, cachedResponse }) => (cachedResponse && !swapped(request, cachedResponse) ? cachedResponse : null),
}])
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
  /** photo de l'ami ou du groupe (même format que profiles.avatar_url) ; g : groupe (carré arrondi) */
  av?: string | null; g?: boolean
  /** ticket signé par le serveur : permet de répondre / marquer comme lu depuis la notif (notifs.sql) */
  tk?: string
  /** mes messages non lus, toutes convs confondues (pastille de l'icône, iPhone) */
  un?: number
  e2ee?: PushCipher }

/** Gardé avec la notif affichée. r : de quoi répondre (compte, conv, clé, ticket) ; k absent = clé déjà sur le téléphone */
type NotifData = { url: string; lines?: string[]; mids?: (number | null)[]; n?: number; at?: string; conv?: string; tk?: string
  r?: { e: number; k?: string } }
type Action = { action: string; title: string; type?: 'button' | 'text'; placeholder?: string }
type Options = NotificationOptions & { renotify?: boolean; actions?: Action[] }

/** Boutons de la notif (Android ; 2 au maximum, ignorés sur iPhone) */
const actionsOf = (d: NotifData): Action[] => !d.tk ? [] : [
  ...(d.r ? [{ action: 'reply', title: 'Répondre', type: 'text' as const, placeholder: 'Ton message' }] : []),
  { action: 'read', title: 'Marquer comme lu' },
]

/** Texte de la notif pour un message déchiffré */
function bodyText(b: Body) {
  const kind = b.p ? (b.p.v ? '🎬 Vidéo' : '📷 Photo') : b.f ? fileLabel(b.f) : ''
  return kind ? kind + (b.t ? ' : ' + b.t : '') : b.t
}
/** Déchiffre le message reçu ; sinon texte neutre du serveur, avec la raison (historique des notifs) */
async function decryptBody(d: Payload): Promise<{ text: string; why?: string; r?: NotifData['r'] }> {
  const x = d.e2ee
  if (!x) return { text: d.body }
  try {
    await ready()
    const [key, me, pins] = await Promise.all([local.epochKey(x.c, x.e), local.identity(), local.pins()])
    const r = openPush(x, key, me, pins[x.a]?.signs ?? [])
    if ('why' in r) return { text: d.body, why: `sans texte : ${r.why}` }
    const t = x.prefix + bodyText(r.body)
    // Répondre : clé de la conv sur le téléphone, ou reçue avec un message signé par une clé déjà connue (sealReply)
    return { text: t.length > 120 ? t.slice(0, 119) + '…' : t, r: key ? { e: x.e } : r.pinned && x.k ? { e: x.e, k: x.k } : undefined }
  } catch (e) { return { text: d.body, why: `sans texte : ${String((e as Error)?.message ?? e).slice(0, 60)}` } }
}

// ---------- Photo de l'ami ou du groupe dans la notif ----------
const SUPA = import.meta.env.VITE_SUPABASE_URL as string
const SIZE = 192
/** Dessine l'avatar comme dans l'appli (photo, logo ou initiales) ; null = on garde le logo de LePtiGrp */
async function avatarIcon(d: Payload): Promise<string | null> {
  if (d.av === undefined) return null
  const c = new OffscreenCanvas(SIZE, SIZE)
  const g = c.getContext('2d')
  if (!g) return null
  g.beginPath()
  if (d.g) g.roundRect(0, 0, SIZE, SIZE, SIZE * 0.3); else g.arc(SIZE / 2, SIZE / 2, SIZE / 2, 0, 7)
  g.clip()
  const text = (t: string, bg: string, font: string) => {
    g.fillStyle = bg; g.fillRect(0, 0, SIZE, SIZE)
    g.fillStyle = '#fff'; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'
    g.fillText(t, SIZE / 2, SIZE * 0.54)
  }
  if (d.av?.startsWith('emoji:')) {
    const [, emoji, bg] = d.av.split(':')
    text(emoji, bg, `${SIZE * 0.55}px sans-serif`)
  } else if (d.av?.startsWith(`${SUPA}/storage/v1/object/public/avatars/`)) {
    const cache = await caches.open(AVATARS)
    let res = await cache.match(d.av)
    if (!res) {
      res = await fetch(d.av, { mode: 'cors', credentials: 'omit' })
      if (!res.ok) return null
      await cache.put(d.av, res.clone())
    }
    const img = await createImageBitmap(await res.blob())
    const k = SIZE / Math.min(img.width, img.height)
    g.drawImage(img, (SIZE - img.width * k) / 2, (SIZE - img.height * k) / 2, img.width * k, img.height * k)
  } else text(initialsOf(d.title), colorOf(d.title), `600 ${SIZE * 0.4}px sans-serif`)
  const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return `data:image/png;base64,${btoa(s)}`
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
const android = /Android/.test(self.navigator.userAgent)
/** Ferme une notif. Chrome Android ne sait fermer que les notifs affichées depuis son dernier démarrage : s'il a été
 *  arrêté entre-temps (mémoire, appli fermée), close() ne fait rien et la notif reste. On la réaffiche donc à
 *  l'identique (même tag, sans son ni vibration) juste avant : Chrome la reconnaît, et la fermeture marche. */
async function dismiss(n: Notification) {
  if (android && n.tag) {
    try {
      await self.registration.showNotification(n.title, {
        body: n.body, tag: n.tag, renotify: false, silent: true, data: n.data, icon: n.icon, badge: '/badge-v1.png',
      } as NotificationOptions)
      await new Promise((r) => setTimeout(r, 150))
      ;(await self.registration.getNotifications({ tag: n.tag })).forEach((x) => x.close())
      return
    } catch { /* fermeture simple ci-dessous */ }
  }
  n.close()
}
/** Ferme les notifs qui ne passent pas `keep` ; renvoie combien ont été fermées (historique des notifs).
 *  Une fermeture à la fois : l'appli la demande souvent deux fois de suite (ouverture, puis messages chargés). */
let closing: Promise<unknown> = Promise.resolve()
const closeWhere = (keep: (n: Notification) => boolean) => {
  const run = closing.then(async () => {
    const list = (await self.registration.getNotifications()).filter((n) => !keep(n))
    for (const n of list) await dismiss(n)
    return list.length
  })
  closing = run.catch(() => {})
  return run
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
      const alreadyRead = async () => !!d.conv && !!d.at && Date.parse(d.at) <= await readUpTo(d.conv)
      if (await alreadyRead()) return await skip(d, 'message déjà lu')
      // Même conversation = même tag : la nouvelle notif remplace l'ancienne. Sans renotify, Android la remplace
      // en silence (ni son ni vibration) : on croyait ne recevoir que la 1re. On empile aussi les derniers messages.
      // Déchiffrement limité à 4 s : au-delà, texte neutre plutôt que pas de notif du tout
      const [{ text: body, why, r }, icon] = await Promise.all([
        withTimeout<{ text: string; why?: string; r?: NotifData['r'] }>(decryptBody(d), 4000, { text: d.body, why: 'sans texte : déchiffrement trop long' }),
        withTimeout(avatarIcon(d).catch(() => null), 2500, null),
      ])
      const stack = d.tag && d.url.startsWith('/c/')
      const before = stack ? await self.registration.getNotifications({ tag: d.tag }) : []
      const prev = before[0]?.data as NotifData | undefined
      const lines = [...(prev?.lines ?? []), body].slice(-6)
      // numéro du message de chaque ligne : pour la remplacer s'il est supprimé
      const mids = [...(prev?.mids ?? (prev?.lines ?? []).map(() => null)), d.mid ?? null].slice(-6)
      const n = (prev?.n ?? 0) + 1
      const data: NotifData = { url: d.url, lines, mids, n, conv: d.conv, at: d.at, tk: d.tk, r }
      const what = d.tag.endsWith('-reaction') ? 'réactions' : 'messages'
      // iPhone : même tag ne remplace pas l'ancienne notif (WebKit 258922), elles s'empileraient
      if (apple) before.forEach((x) => x.close())
      await self.registration.showNotification(n > 1 ? `${d.title} · ${n} ${what}` : d.title, {
        body: lines.join('\n'), tag: d.tag || undefined, renotify: !!d.tag, data,
        icon: icon ?? logoPng(seasonOf()), badge: '/badge-v1.png', actions: actionsOf(data),
      } as Options)
      if (d.un !== undefined) setBadge(d.un)
      // Conv lue pendant le déchiffrement (jusqu'à 4 s) : l'appli a effacé les notifs avant que celle-ci s'affiche
      if (d.tag && await alreadyRead()) {
        ;(await self.registration.getNotifications({ tag: d.tag })).forEach((x) => x.close())
        return await phoneLog({ t: Date.now(), mid: d.mid, title: d.title, shown: false, why: 'lue pendant l\'affichage' })
      }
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
      const data = n.data as NotifData | null
      const i = data?.mids?.indexOf(d.mid ?? -1) ?? -1
      if (!data?.lines || i < 0) continue
      if (d.erase) {
        const lines = data.lines.filter((_, j) => j !== i)
        const mids = data.mids!.filter((_, j) => j !== i)
        const left = Math.max(0, (data.n ?? data.lines.length) - 1)
        if (!lines.length || !left) {
          await dismiss(n)
          await skip({ ...d, title: 'Message annulé' }, 'notif retirée')
          return
        }
        const base = n.title.replace(/ · \d+ messages$/, '')
        await self.registration.showNotification(left > 1 ? `${base} · ${left} messages` : base, {
          body: lines.join('\n'), tag: n.tag || undefined, renotify: false, silent: true, data: { ...data, lines, mids, n: left },
          icon: n.icon, badge: '/badge-v1.png', actions: actionsOf(data),
        } as Options)
        return await phoneLog({ t: Date.now(), mid: d.mid, title: 'Message annulé', shown: true, why: 'ligne retirée' })
      }
      const lines = data.lines.map((l, j) => (j === i ? d.body : l))
      await self.registration.showNotification(n.title, {
        body: lines.join('\n'), tag: n.tag || undefined, renotify: false, silent: true, data: { ...data, lines },
        icon: n.icon, badge: '/badge-v1.png', actions: actionsOf(data),
      } as Options)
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
  } else if (d?.type === 'clear-all') {
    event.waitUntil(closeWhere(() => false))  // déconnexion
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

// ---------- Boutons de la notif ----------
const FN = `${SUPA}/functions/v1/push`
/** Demande signée par le ticket de la notif ; un nouvel essai si le réseau flanche. null = pas de réponse du serveur */
async function callPush(body: Record<string, unknown>): Promise<string | null> {
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
      if (res.status < 500) return ((await res.json()) as { result?: string }).result ?? 'denied'
    } catch { /* réseau */ }
    await new Promise((r) => setTimeout(r, 1500))
  }
  return null
}
async function markReadFromNotif(n: Notification) {
  const d = n.data as NotifData
  await dismiss(n)
  if (d.conv && d.at) await setRead(d.conv, d.at)
  await callPush({ event: 'notif_read', ticket: d.tk })
}
/** Réponse écrite dans la notif : chiffrée et signée ici, le serveur ne voit jamais le texte */
async function replyFromNotif(n: Notification, text: string) {
  const d = n.data as NotifData
  const conv = d.conv!, cid = crypto.randomUUID()
  await ready()
  const me = await local.identity()
  if (!me) return self.clients.openWindow(d.url)
  const ciphertext = text.length > MAX_TEXT ? null : sealReply(me, await local.epochKey(conv, d.r!.e), d.r!.k, conv, d.r!.e, cid, text)
  const result = ciphertext ? await callPush({ event: 'notif_reply', ticket: d.tk, client_id: cid, epoch: d.r!.e, ciphertext }) : 'epoch'
  // Répondre = avoir lu. dismiss() réaffiche puis ferme : sans ça Android garde la notif avec sa roue d'attente
  if (d.at) await setRead(conv, d.at)
  await dismiss(n)
  if (result === 'ok') return
  // Réseau coupé ou clé de la conv changée : la réponse est gardée, l'appli l'envoie à son ouverture (même client_id)
  if (result !== 'denied') {
    await saveNotifReply({ uid: me.uid, conv, cid, text })
    ;(await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).forEach((w) => w.postMessage({ type: 'notif-reply' }))
  }
  await self.registration.showNotification(result === 'denied' ? 'Réponse refusée' : 'Réponse en attente', {
    body: result === 'denied' ? 'Tu ne peux pas écrire dans cette conversation.' : `« ${text.slice(0, 80)} »\nTouche pour ouvrir l'appli et l'envoyer.`,
    tag: `${conv}-reply`, data: { url: d.url } satisfies NotifData, icon: n.icon, badge: '/badge-v1.png',
  })
}

self.addEventListener('notificationclick', (event) => {
  const n = event.notification, d = n.data as NotifData | null
  const reply = ((event as NotificationEvent & { reply?: string | null }).reply ?? '').trim()
  if (event.action === 'read' && d?.tk) { event.waitUntil(markReadFromNotif(n)); return }
  // navigateur sans champ de réponse : le bouton ouvre simplement la conv (ci-dessous)
  if (event.action === 'reply' && reply && d?.tk && d.r && d.conv) { event.waitUntil(replyFromNotif(n, reply)); return }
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
