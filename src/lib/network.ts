import { useEffect, useState, useSyncExternalStore } from 'react'
import { supabase, type Message } from './supabase'
import { encryptMessage, forgetDevice } from './e2ee'
import type { PhotoRef, FileRef, ReplyRef, DebtRef, TodoRef } from './crypto/core'
import { takeNotifReplies, REPLIES } from './notifReplies'
import { partId, splitText, type PartRef } from './longText'
import { setBadge } from './badge'

// ---------- État de la connexion ----------

const onlineSubscribe = (cb: () => void) => {
  window.addEventListener('online', cb); window.addEventListener('offline', cb)
  return () => { window.removeEventListener('online', cb); window.removeEventListener('offline', cb) }
}
export const useOnline = () => useSyncExternalStore(onlineSubscribe, () => navigator.onLine)

/** Appelle `fn` au retour du réseau et quand l'appli revient au premier plan (pour rattraper ce qui a été manqué) */
export function useOnResume(fn: () => void) {
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') fn() }
    window.addEventListener('online', fn)
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.removeEventListener('online', fn); document.removeEventListener('visibilitychange', onVisible) }
  }, [fn])
}

// ---------- Cache local (affichage hors-ligne) ----------

export function readCache<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(`cache:${key}`); return v ? (JSON.parse(v) as T) : fallback } catch { return fallback }
}
export function writeCache(key: string, value: unknown) {
  try { localStorage.setItem(`cache:${key}`, JSON.stringify(value)) } catch { /* stockage plein ou bloqué */ }
}

// ---------- File d'attente des messages (envoi hors-ligne) ----------

export type Pending = Pick<Message, 'conversation_id' | 'author_id' | 'mentions' | 'mention_all' | 'created_at'>
  & { content: string; client_id: string; failed?: string; photo?: PhotoRef; file?: FileRef; reply?: ReplyRef; debts?: DebtRef; todo?: TodoRef; part?: PartRef; snap?: boolean }

const KEY = 'outbox'
const listeners = new Set<() => void>()
let outbox: Pending[] = readCache<Pending[]>(KEY, [])
let flushing = false
// Message en train de partir (chiffrement + envoi) et ceux annulés pendant ce temps
let inFlight: string | null = null
const cancelled = new Set<string>()

// Message enregistré par le serveur : transmis tout de suite au chat, sans attendre le temps réel
// (sinon il disparaît un instant entre la fin de l'envoi et son retour)
const sentListeners = new Set<(m: Message) => void>()
export function onSent(cb: (m: Message) => void) { sentListeners.add(cb); return () => { sentListeners.delete(cb) } }
export const onSentEmit = (m: Message) => sentListeners.forEach((l) => l(m))

function set(next: Pending[]) { outbox = next; writeCache(KEY, next); listeners.forEach((l) => l()) }

export function usePending(convId: string) {
  const [, force] = useState(0)
  useEffect(() => { const l = () => force((n) => n + 1); listeners.add(l); return () => { listeners.delete(l) } }, [])
  return outbox.filter((p) => p.conversation_id === convId)
}

/** Tous les envois en attente (liste des discussions : « en cours d'envoi ») */
export function useAllPending() {
  const [, force] = useState(0)
  useEffect(() => { const l = () => force((n) => n + 1); listeners.add(l); return () => { listeners.delete(l) } }, [])
  return outbox
}

/** Texte trop long : enregistré en plusieurs messages, montrés comme un seul. Pièce jointe, citation et mentions restent sur le premier. */
export function splitMessage<T extends { content: string; mentions: string[]; mention_all: boolean; client_id?: string; photo?: PhotoRef; file?: FileRef; reply?: ReplyRef }>(m: T): (T & { client_id: string; part?: PartRef })[] {
  const client_id = m.client_id ?? crypto.randomUUID()
  const texts = splitText(m.content, m.photo || m.file ? JSON.stringify([m.photo, m.file]).length : 0)
  if (texts.length < 2) return [{ ...m, client_id }]
  return texts.map((content, k) => ({
    ...m, content, client_id: k ? partId(k + 1) : client_id, part: { g: client_id, i: k + 1, n: texts.length, ...(k ? { x: texts[0].slice(0, 120) } : {}) },
    ...(k ? { mentions: [], mention_all: false, photo: undefined, file: undefined, reply: undefined } : {}),
  }))
}

export function queueMessage(m: Omit<Pending, 'client_id' | 'created_at'> & { client_id?: string }) {
  const now = Date.now()
  set([...outbox, ...splitMessage(m).map((x, k) => ({ ...x, created_at: new Date(now + k).toISOString() }))])
  flushOutbox()
}

export function dropPending(clientId: string) { set(outbox.filter((p) => p.client_id !== clientId)) }

/** Morceau d'un message séparé, montré avec le premier ; visible seul seulement si lui seul n'est pas parti */
export const hiddenPending = (p: Pending, all: Pending[]) =>
  !!p.part && p.part.i > 1 && (!p.failed || all.some((x) => x.client_id === p.part!.g && x.failed))
export const pendingParts = (g: string) => outbox.filter((p) => p.part?.g === g)

/** Annule un message en cours d'envoi : il disparaît tout de suite et complètement. Encore dans la file :
 *  il ne part jamais. Déjà en route : effacé du serveur dès qu'il y arrive (cancel_message, cancel.sql).
 *  Sa photo / vidéo / son fichier, déjà envoyé dans le stockage, est effacé aussi. */
export function cancelPending(clientId: string) {
  const p = outbox.find((x) => x.client_id === clientId)
  if (!p) return
  // message séparé : ses autres morceaux partent avec lui
  if (p.part?.i === 1) outbox.filter((x) => x.part && x.part.i > 1 && x.part.g === clientId).forEach((x) => cancelPending(x.client_id))
  if (inFlight === clientId) cancelled.add(clientId)
  else if (p.photo || p.file) void supabase.storage.from('media').remove([`${p.conversation_id}/${clientId}`]).catch(() => {})
  dropPending(clientId)
}
const eraseSent = (clientId: string) => supabase.rpc('cancel_message', { cid: clientId }).then(({ error }) => {
  if (error) console.warn('annulation', error.message)
}, () => {})
export function retryPending(clientId: string) {
  set(outbox.map((p) => (p.client_id === clientId || p.part?.g === clientId ? { ...p, failed: undefined } : p))); flushOutbox()
}

/** Envoie les messages en attente, dans l'ordre. Sans réseau, on garde tout pour plus tard. */
export async function flushOutbox() {
  if (flushing || !navigator.onLine) return
  flushing = true
  try {
    for (const p of outbox.filter((x) => !x.failed)) {
      if (!outbox.some((x) => x.client_id === p.client_id)) continue  // annulé entre-temps
      const { failed: _f, created_at: _c, photo, file, reply: _r, debts: _d, todo: _t, part: _p, snap, ...row } = p
      // photo / vidéo envoyée en caché : invisible chez les autres tant qu'ils ne l'ont pas ouverte (snap.sql)
      const media_kind = photo ? (photo.v ? 'video' : 'photo') : file ? 'file' : null
      // Chiffré juste avant l'envoi, avec la clé à jour de la conversation
      let error: { message: string } | null
      inFlight = p.client_id
      let tried = false
      try {
        const enc = await encryptMessage(p)
        if (cancelled.has(p.client_id)) throw new Error('cancelled')
        let data: Message[] | null
        const base = { ...row, ...enc, content: null, has_media: !!(photo || file), ...(snap && photo ? { snap: true } : {}) }
        tried = true
        const up = (r: object) => supabase.from('messages').upsert(r, { onConflict: 'client_id', ignoreDuplicates: true }).select()
        ;({ data, error } = await up(media_kind ? { ...base, media_kind } : base))
        // snap.sql pas encore lancé : on envoie quand même (la photo restera visible tout de suite chez les autres)
        if (error && media_kind && /media_kind/.test(error.message)) ({ data, error } = await up(base))
        if (!error && !cancelled.has(p.client_id)) data?.forEach((m) => sentListeners.forEach((l) => l(m)))
      } catch (e) {
        error = { message: (e as Error)?.message ?? String(e) }
      } finally { inFlight = null }
      // annulé pendant l'envoi : déjà retiré de la file (et du serveur s'il y était arrivé)
      if (cancelled.delete(p.client_id)) {
        // parti quand même (ou réponse perdue en route) : effacé du serveur
        if (tried) await eraseSent(p.client_id)
        if (p.photo || p.file) void supabase.storage.from('media').remove([`${p.conversation_id}/${p.client_id}`]).catch(() => {})
        continue
      }
      if (!error) { set(outbox.filter((x) => x.client_id !== p.client_id)); continue }
      // Erreur réseau : on réessaiera ; erreur refusée par le serveur (droits…) : on la signale
      if (!navigator.onLine || /fetch|network|Failed|JWT/i.test(error.message)) break
      set(outbox.map((x) => (x.client_id === p.client_id ? { ...x, failed: error.message } : x)))
    }
  } finally { flushing = false }
}

/** À lancer une fois au démarrage : renvoi au retour du réseau + toutes les 20 s s'il reste des messages */
let started = false
export function startOutbox() {
  void queueNotifReplies()
  if (started) return flushOutbox()
  started = true
  // réponse écrite dans une notif et pas partie : le service worker prévient, ou on la trouve en revenant dans l'appli
  navigator.serviceWorker?.addEventListener('message', (e) => { if ((e.data as { type?: string } | null)?.type === 'notif-reply') void queueNotifReplies() })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void queueNotifReplies() })
  window.addEventListener('online', flushOutbox)
  setInterval(() => { if (outbox.some((p) => !p.failed)) flushOutbox() }, 20000)
  flushOutbox()
}

async function queueNotifReplies() {
  try {
    for (const r of await takeNotifReplies()) {
      if (!outbox.some((p) => p.client_id === r.cid)) queueMessage({ conversation_id: r.conv, author_id: r.uid, content: r.text, mentions: [], mention_all: false, client_id: r.cid })
    }
  } catch { /* cache indisponible */ }
}

/** À la déconnexion : on efface les données en cache (un autre compte peut se connecter sur ce téléphone) */
export function clearCache() {
  try { Object.keys(localStorage).filter((k) => k.startsWith('cache:')).forEach((k) => localStorage.removeItem(k)) } catch { /* rien */ }
  outbox = []
  // Photos gardées hors ligne (profils, groupes, photos chiffrées des convs), pièces jointes des événements,
  // et côté service worker : historique des notifs reçues (titres) et « lu jusqu'à » par conv
  try { ['avatars-v1', 'media-v1', 'event-files-v1', 'push-log-v1', 'notif-read-v1', REPLIES].forEach((c) => caches.delete(c).catch(() => {})) } catch { /* Cache API absente */ }
  // notifications encore affichées (aperçus de messages déchiffrés) et données de la session de l'onglet
  try { navigator.serviceWorker?.getRegistration().then((r) => (navigator.serviceWorker.controller ?? r?.active)?.postMessage({ type: 'clear-all' })).catch(() => {}) } catch { /* rien */ }
  setBadge(0)
  try { sessionStorage.clear() } catch { /* rien */ }
  forgetDevice()
}
