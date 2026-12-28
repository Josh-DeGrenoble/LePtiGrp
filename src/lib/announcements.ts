/**
 * Annonces des admins (announcements.sql) : conv officielle « LePtiGrp », en lecture seule.
 * Texte et fichiers en clair : le même contenu part à beaucoup de monde, il n'y a pas de clé de conversation.
 */
import { supabase } from './supabase'
import { readCache, writeCache } from './network'
import { cleanName, detectType } from './eventFiles'
import type { FriendWithTags } from './friends'

/** p : chemin dans le bucket, n : nom, m : type vérifié, s : taille */
export type AnnFile = { p: string; n: string; m: string; s: number }
export type Announcement = { id: string; title: string; body: string; files: AnnFile[]; test: boolean; created_at: string; read_at: string | null }

const BUCKET = 'announcements'
const CACHE = 'announcements'
export const APK = 'application/vnd.android.package-archive'
export const ANN_FILE_MAX = 20 * 1024 * 1024
export const ANN_FILES = 5

export const cachedAnnouncements = () => readCache<Announcement[]>(CACHE, [])
export const unreadAnnouncements = () => cachedAnnouncements().filter((a) => !a.read_at).length

/** Mes annonces, de la plus ancienne à la plus récente ; null : pas de réseau, ou announcements.sql pas lancé */
export async function fetchAnnouncements(me: string): Promise<Announcement[] | null> {
  const { data, error } = await supabase.from('announcement_recipients')
    .select('read_at, announcements!inner(id, title, body, files, test, created_at)').eq('user_id', me)
  if (error || !data) return null
  const list = (data as unknown as { read_at: string | null; announcements: Omit<Announcement, 'read_at'> }[])
    .map((r) => ({ ...r.announcements, read_at: r.read_at }))
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  writeCache(CACHE, list)
  return list
}

/** Conv affichée : tout est lu (gardé aussi sur le téléphone, pour la liste et la pastille) */
export async function markAnnouncementsRead() {
  const { error } = await supabase.rpc('read_announcements')
  if (error) return
  const now = new Date().toISOString()
  writeCache(CACHE, cachedAnnouncements().map((a) => ({ ...a, read_at: a.read_at ?? now })))
}

// ---------- Fichiers ----------

const blobs = new Map<string, Promise<Blob>>()
export function annFileBlob(f: AnnFile): Promise<Blob> {
  const hit = blobs.get(f.p)
  if (hit) return hit
  const p = supabase.storage.from(BUCKET).download(f.p).then(({ data, error }) => {
    if (error || !data) throw new Error(navigator.onLine ? 'Fichier introuvable.' : 'Pas de réseau : réessaie une fois connecté.')
    return new Blob([data], { type: f.m })
  })
  blobs.set(f.p, p)
  p.catch(() => blobs.delete(f.p))
  return p
}

/** Certains sélecteurs de fichiers Android donnent une copie temporaire renommée : « -1141454788_LePtiGrp-1.8.apk_temp » */
export const realName = (name: string) => name.replace(/^-?\d{6,}_(?=.)/, '').replace(/(\.[a-z0-9]{2,6})[._]te?mp$/i, '$1')

/** Vrai .apk : archive zip dont le sommaire (à la fin) cite AndroidManifest.xml ; le nom du fichier ne compte pas */
async function isApk(file: File) {
  const b = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  if (!(b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4)) return false
  const end = await file.slice(Math.max(0, file.size - 2 * 1024 * 1024)).arrayBuffer()
  return new TextDecoder('latin1').decode(end).includes('AndroidManifest.xml')
}

/** Fichier prêt à joindre : nom d'origine retrouvé et type vérifié d'après le contenu ; null : type non accepté.
 *  Les .apk ne sont acceptés QUE dans les annonces des admins, et finissent toujours par .apk (sinon pas installables). */
export async function prepareAnnFile(raw: File): Promise<{ file: File; m: string } | null> {
  const name = realName(raw.name)
  const named = (n: string) => (n === raw.name ? raw : new File([raw], n, { type: raw.type }))
  if (await isApk(raw)) return { file: named(/\.apk$/i.test(name) ? name : `${name}.apk`), m: APK }
  const file = named(name)
  const m = await detectType(file)
  return m ? { file, m } : null
}

export async function uploadAnnFile(file: File, m: string): Promise<AnnFile> {
  const p = crypto.randomUUID()
  const { error } = await supabase.storage.from(BUCKET).upload(p, new Blob([file], { type: m }), { contentType: m, upsert: false })
  if (error) throw error
  return { p, n: cleanName(file.name), m, s: file.size }
}
export async function removeAnnFiles(paths: string[]) {
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths).catch(() => {})
}

// ---------- Destinataires (admin) ----------

export type AdminUser = { id: string; display_name: string; avatar_url: string | null; android: boolean; iphone: boolean }
export type Phones = { android: boolean; iphone: boolean }
export type Mode = 'all' | 'tag' | 'pick'

/** Les deux cochés = tout le monde, y compris les comptes sans téléphone reconnu (ordinateur seulement) */
export const byPhone = (users: AdminUser[], ph: Phones) =>
  ph.android && ph.iphone ? users : users.filter((u) => (ph.android && u.android) || (ph.iphone && u.iphone))

export const withTag = (friends: FriendWithTags[], tags: string[]) =>
  new Set(friends.filter((f) => f.tags.some((t) => tags.includes(t.id))).map((f) => f.id))

/** Le téléphone filtre toujours, quel que soit le choix des personnes */
export function recipients(users: AdminUser[], ph: Phones, mode: Mode, tagged: Set<string>, picked: string[]) {
  const base = byPhone(users, ph)
  return mode === 'all' ? base : mode === 'tag' ? base.filter((u) => tagged.has(u.id)) : base.filter((u) => picked.includes(u.id))
}

/** « 11 personnes : 8 Android, 3 iPhone » */
export function countLabel(users: AdminUser[]) {
  const n = users.length, a = users.filter((u) => u.android).length, i = users.filter((u) => u.iphone).length
  return { n: `${n} personne${n > 1 ? 's' : ''}`, detail: [a && `${a} Android`, i && `${i} iPhone`].filter(Boolean).join(', ') }
}
