/**
 * Photos et vidéos envoyées « en caché » (snap.sql, messages.snap) : chez les autres, elles n'apparaissent pas dans le
 * chat tant qu'elles n'ont pas été ouvertes (bouton photo du chat ou de l'accueil). Une fois vues, elles s'affichent
 * normalement. Les photos envoyées normalement s'affichent tout de suite.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { supabase, type Message } from './supabase'
import { readCache, writeCache } from './network'

const KEY = 'snap-seen'
const OUT = 'snap-seen-out'
// Ouvertes (sur ce téléphone ou ailleurs) : ids de messages ; gardées en cache pour ne rien faire clignoter
let seen = new Set<number>(readCache<number[]>(KEY, []))
let outbox: number[] = readCache<number[]>(OUT, [])
let version = 0
const listeners = new Set<() => void>()
const changed = () => { version++; writeCache(KEY, [...seen].slice(-3000)); listeners.forEach((l) => l()) }
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }

const SNAP_DAYS = 30
/** Photo / vidéo cachée d'un autre, pas encore ouverte (au-delà de 30 jours, elle s'affiche d'office) */
export function isHiddenSnap(m: Message, me: string) {
  return !!m.snap && !!m.has_media && !!m.author_id && m.author_id !== me && !m.deleted_at && !m.media_expired_at
    && !seen.has(m.id) && Date.now() - Date.parse(m.created_at) < SNAP_DAYS * 86400e3
}

/** Marque comme vues (tout de suite ici, puis sur le serveur ; hors ligne : au retour du réseau) */
export function markSnapsSeen(ids: number[]) {
  const fresh = ids.filter((id) => id > 0 && !seen.has(id))
  if (!fresh.length) return
  fresh.forEach((id) => seen.add(id))
  outbox = [...new Set([...outbox, ...fresh])]
  writeCache(OUT, outbox)
  changed()
  flushSeen()
}

let flushing = false
export async function flushSeen() {
  if (flushing || !outbox.length || !navigator.onLine) return
  flushing = true
  try {
    const batch = outbox.slice(0, 200)
    const { error } = await supabase.rpc('mark_media_seen', { ids: batch })
    if (!error) { outbox = outbox.filter((id) => !batch.includes(id)); writeCache(OUT, outbox) }
  } finally { flushing = false }
}
if (typeof window !== 'undefined') window.addEventListener('online', () => { flushSeen() })

/** Celles déjà ouvertes dans cette conversation (sur n'importe quel appareil) : à charger à l'ouverture du chat */
export async function loadSeen(convId: string) {
  flushSeen()
  const { data, error } = await supabase.from('media_views').select('message_id, messages!inner(conversation_id)').eq('messages.conversation_id', convId).limit(5000)
  if (error || !data) return
  let n = 0
  for (const r of data as { message_id: number }[]) if (!seen.has(r.message_id)) { seen.add(r.message_id); n++ }
  if (n) changed()
}

/** Rafraîchit l'affichage quand des photos sont ouvertes */
export function useSnapVersion() { return useSyncExternalStore(subscribe, () => version) }

/** Photos / vidéos pas encore ouvertes, toutes convs (conv absente) ou une seule */
export function useUnseen(convId?: string) {
  const key = `unseen:${convId ?? 'all'}`
  const [rows, setRows] = useState<Message[]>(() => readCache<Message[]>(key, []))
  const [names, setNames] = useState<Record<string, string>>(() => readCache<Record<string, string>>('snap-names', {}))
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('unseen_media', convId ? { conv: convId } : {})
    if (error || !data) return
    const ms = data as Message[]
    setRows(ms); writeCache(key, ms.slice(-60))
    const ids = [...new Set(ms.map((m) => m.author_id).filter((a): a is string => !!a))]
    if (!ids.length) return
    const { data: ps } = await supabase.from('profiles').select('id, display_name').in('id', ids)
    if (ps) setNames((n) => { const x = { ...n }; for (const p of ps as { id: string; display_name: string }[]) x[p.id] = p.display_name; writeCache('snap-names', x); return x })
  }, [convId, key])
  useEffect(() => { load() }, [load])
  const v = useSnapVersion()
  // tableau stable : useDecrypted relance un déchiffrement (puis un rendu) à chaque nouveau tableau, sinon boucle sans fin
  const visible = useMemo(() => rows.filter((m) => !seen.has(m.id)), [rows, v])  // eslint-disable-line react-hooks/exhaustive-deps
  return { rows: visible, names, reload: load }
}
