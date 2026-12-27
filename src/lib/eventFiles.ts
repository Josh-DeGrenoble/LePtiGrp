/**
 * Pièces jointes des événements (billet, PDF, photo…), chiffrées sur le téléphone avant l'envoi.
 * - Visible par les autres : la clé du fichier est dans la ligne event_files, lisible par les participants (RLS).
 * - Privé : la clé est scellée pour mon seul compte (crypto_box_seal) : personne d'autre, serveur compris, ne peut l'ouvrir.
 * Voir supabase/event_files.sql (bucket privé, liste blanche des types, 10 Mo max).
 */
import { supabase } from './supabase'
import { ready, sealFile, openFile, sealKeyFor, openSharedKey, b64, unb64 } from './crypto/core'
import { identity } from './e2ee'
import { saveFile } from './media'

export type EventFile = {
  id: string; event_id: string; owner_id: string; name: string; mime: string; size: number
  shared: boolean; k: string; kpk: string | null; created_at: string
}

const BUCKET = 'event-files'
export const MAX_SIZE = 10 * 1024 * 1024
/** Par personne et par événement (vérifié en base, event_files.sql) */
export const MAX_FILES = 10

/** Types acceptés (liste blanche, la même que la contrainte SQL) et leur extension imposée au téléchargement */
const TYPES: Record<string, { ext: string; exts: string[] }> = {
  'application/pdf': { ext: 'pdf', exts: ['pdf'] },
  'image/jpeg': { ext: 'jpg', exts: ['jpg', 'jpeg'] },
  'image/png': { ext: 'png', exts: ['png'] },
  'image/webp': { ext: 'webp', exts: ['webp'] },
  'image/gif': { ext: 'gif', exts: ['gif'] },
  'image/heic': { ext: 'heic', exts: ['heic'] },
  'image/heif': { ext: 'heif', exts: ['heif'] },
  'application/vnd.apple.pkpass': { ext: 'pkpass', exts: ['pkpass'] },
  'text/plain': { ext: 'txt', exts: ['txt'] },
}
/** Affichés dans l'appli (les autres types sont seulement téléchargés) ; jamais de SVG ni de HTML */
export const VIEWABLE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x)
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

/**
 * Vrai type du fichier, d'après son extension ET ses premiers octets (un .pdf qui n'en est pas un est refusé).
 * null : type non accepté.
 */
export async function detectType(file: File): Promise<string | null> {
  const ext = file.name.toLowerCase().split('.').pop() ?? ''
  const mime = Object.keys(TYPES).find((m) => TYPES[m].exts.includes(ext)) ?? (TYPES[file.type] ? file.type : null)
  if (!mime) return null
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const ok: Record<string, () => boolean> = {
    'application/pdf': () => startsWith(head, ascii('%PDF-')),
    'image/jpeg': () => startsWith(head, [0xff, 0xd8, 0xff]),
    'image/png': () => startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'image/gif': () => startsWith(head, ascii('GIF8')),
    'image/webp': () => startsWith(head, ascii('RIFF')) && startsWith(head, ascii('WEBP'), 8),
    'image/heic': () => startsWith(head, ascii('ftyp'), 4),
    'image/heif': () => startsWith(head, ascii('ftyp'), 4),
    'application/vnd.apple.pkpass': () => startsWith(head, [0x50, 0x4b, 0x03, 0x04]),  // archive zip
    'text/plain': () => !head.includes(0),
  }
  return ok[mime]() ? mime : null
}

/** Nom de fichier propre : sans dossier, caractères de contrôle ni caractères interdits, 120 caractères max */
export function cleanName(name: string) {
  const base = (name.split(/[\\/]/).pop() ?? '')
    .normalize('NFC')
    .replace(/[\p{Cc}\p{Cf}<>:"|?*]/gu, '')   // contrôle, invisibles (RTL…), interdits sous Windows
    .replace(/\s+/g, ' ').replace(/^[\s.]+|[\s.]+$/g, '')
  if (!base) return 'fichier'
  if (base.length <= 120) return base
  const dot = base.lastIndexOf('.')
  const ext = dot > 0 && base.length - dot <= 10 ? base.slice(dot) : ''
  return base.slice(0, 120 - ext.length) + ext
}

/** Nom au téléchargement : l'extension suit toujours le type vérifié (jamais .html, .svg, .apk…) */
export function downloadName(f: Pick<EventFile, 'name' | 'mime'>) {
  const ext = TYPES[f.mime]?.ext ?? 'bin'
  const dot = f.name.lastIndexOf('.')
  const base = (dot > 0 ? f.name.slice(0, dot) : f.name) || 'fichier'
  return `${base}.${ext}`
}

export const fileSize = (n: number) =>
  n < 1024 ? `${n} o` : n < 1024 * 1024 ? `${Math.round(n / 1024)} Ko` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`

/** Clé du fichier, scellée pour moi seul (privé) ou en clair (visible) */
function keyFields(key: string, shared: boolean): { shared: boolean; k: string; kpk: string | null } {
  if (shared) return { shared: true, k: key, kpk: null }
  const me = identity()
  if (!me) throw new Error('Chiffrement pas encore prêt : réessaie dans un instant.')
  const pk = b64(me.boxPk)
  return { shared: false, k: sealKeyFor(unb64(key), pk), kpk: pk }
}

/** Clé en clair (null : fichier privé scellé pour un autre compte, ou pour mes anciennes clés) */
function keyOf(f: EventFile): string | null {
  if (f.shared) return f.k
  const me = identity()
  if (!me || !f.kpk) return null
  const k = openSharedKey(me, { pk: f.kpk, k: f.k })
  return k ? b64(k) : null
}

/** Pourquoi ce fichier serait refusé (null : accepté) */
export async function fileError(file: File): Promise<string | null> {
  if (file.size > MAX_SIZE) return 'Fichier trop gros : 10 Mo maximum.'
  if (!file.size) return 'Fichier vide.'
  return (await detectType(file)) ? null
    : 'Type de fichier non accepté. Formats possibles : PDF, image (JPG, PNG, WebP, GIF, HEIC), billet Wallet (.pkpass) ou texte.'
}

/** Chiffre et envoie un fichier : la ligne d'abord (elle autorise l'envoi), puis le fichier */
export async function uploadEventFile(eventId: string, file: File, shared: boolean): Promise<EventFile> {
  if (!navigator.onLine) throw new Error('Il faut du réseau pour ajouter un fichier.')
  const refused = await fileError(file)
  if (refused) throw new Error(refused)
  const mime = (await detectType(file))!
  await ready()
  const plain = new Uint8Array(await file.arrayBuffer())
  const { key, data } = sealFile(plain)
  const row = { id: crypto.randomUUID(), event_id: eventId, name: cleanName(file.name), mime, size: file.size, ...keyFields(key, shared) }
  const { data: saved, error } = await supabase.from('event_files').insert(row).select().single()
  if (error) throw error
  const path = `${eventId}/${row.id}`
  const up = await supabase.storage.from(BUCKET).upload(path, new Blob([data as BlobPart]), { contentType: 'application/octet-stream', upsert: false })
  if (up.error) {
    await supabase.from('event_files').delete().eq('id', row.id)
    throw up.error
  }
  await keep(path, data)
  blobs.set(row.id, new Blob([plain as BlobPart], { type: mime }))
  return saved as EventFile
}

/** Case « Visible par les autres » : la clé est rescellée (privé) ou mise en clair (visible) */
export async function setFileShared(f: EventFile, shared: boolean) {
  const key = keyOf(f)
  if (!key) throw new Error('Impossible d\'ouvrir la clé de ce fichier sur ce téléphone.')
  const patch = keyFields(key, shared)
  const { error } = await supabase.from('event_files').update(patch).eq('id', f.id)
  if (error) throw error
  return { ...f, ...patch }
}

/** Supprime la ligne : le fichier est effacé du stockage par le serveur (event_files.sql) */
export async function deleteEventFile(f: EventFile) {
  const { error } = await supabase.from('event_files').delete().eq('id', f.id)
  if (error) throw error
  blobs.delete(f.id)
  const cache = await caches.open(FILES_CACHE).catch(() => null)
  await cache?.delete(cacheKey(`${f.event_id}/${f.id}`)).catch(() => false)
}

// Fichiers chiffrés gardés sur le téléphone (Cache API) : un billet s'ouvre aussi sans réseau, à l'entrée de la salle
export const FILES_CACHE = 'event-files-v1'
const FILES_MAX = 60
const cacheKey = (path: string) => `/__event-files/${path}`
async function keep(path: string, bytes: Uint8Array) {
  const cache = await caches.open(FILES_CACHE).catch(() => null)
  if (!cache) return
  await cache.put(cacheKey(path), new Response(bytes as BlobPart))
    .then(async () => { const keys = await cache.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - FILES_MAX))) await cache.delete(k) })
    .catch(() => { /* stockage plein */ })
}
async function sealedBytes(path: string): Promise<Uint8Array | null> {
  const cache = await caches.open(FILES_CACHE).catch(() => null)
  const hit = await cache?.match(cacheKey(path)).catch(() => undefined)
  if (hit) return new Uint8Array(await hit.arrayBuffer())
  if (!navigator.onLine) return null
  const { data, error } = await supabase.storage.from(BUCKET).download(path)
  if (error || !data) return null
  const bytes = new Uint8Array(await data.arrayBuffer())
  await keep(path, bytes)
  return bytes
}
/** Le fichier est-il déjà sur le téléphone (ouvrable hors ligne) ? */
export async function isKept(f: EventFile) {
  const cache = await caches.open(FILES_CACHE).catch(() => null)
  return !!(await cache?.match(cacheKey(`${f.event_id}/${f.id}`)).catch(() => undefined))
}

const blobs = new Map<string, Blob>()
/** Télécharge (ou reprend du cache) et déchiffre ; le type vient de la base (liste blanche), pas du fichier */
export async function fileBlob(f: EventFile): Promise<Blob> {
  const hit = blobs.get(f.id)
  if (hit) return hit
  await ready()
  const key = keyOf(f)
  if (!key) throw new Error('Ce fichier privé a été chiffré avec d\'anciennes clés : il ne peut plus être ouvert.')
  const sealed = await sealedBytes(`${f.event_id}/${f.id}`)
  if (!sealed) throw new Error(navigator.onLine ? 'Fichier introuvable.' : 'Pas de réseau : ce fichier n\'a pas encore été ouvert sur ce téléphone.')
  const plain = openFile(sealed, key)
  if (!plain) throw new Error('Fichier abîmé : impossible de le déchiffrer.')
  const blob = new Blob([plain as BlobPart], { type: f.mime })
  blobs.set(f.id, blob)
  return blob
}

/** Enregistre le fichier déchiffré sur le téléphone (Android propose ensuite « Ouvrir ») */
export async function saveEventFile(f: EventFile) {
  saveFile(await fileBlob(f), downloadName(f))
}
