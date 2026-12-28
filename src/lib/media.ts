/** Photos chiffrées de bout en bout : compression, chiffrement, envoi dans Supabase Storage, lecture */
import { supabase } from './supabase'
import { ready, sealFile, openFile, type PhotoRef, type FileRef } from './crypto/core'
import { detectType, cleanName, downloadName } from './eventFiles'
import { zip, type ZipEntry } from './zip'
import { reportCrash } from './crash'
import { loadMediabunny } from './mediabunny'
import type { Voice } from './voice'

export type { PhotoRef, FileRef }
const BUCKET = 'media'
const MAX = 1600       // côté le plus long, en pixels
/** Option « Qualité d'origine » à l'envoi : pleine définition (jusqu'à 4096 px), JPEG 0,92 */
export const HD_MAX = 4096
// Réglage « façon WhatsApp » (14/12) : WebP 0,75 (≈ 120-180 Ko en 1600 px), JPEG 0,72 si le navigateur ne sait pas faire du WebP
const WEBP_QUALITY = 0.75
const JPEG_QUALITY = 0.72
const HD_QUALITY = 0.92
/** Taille max d'une vidéo envoyée (après compression) : le stockage gratuit fait 1 Go en tout */
export const VIDEO_MAX = 20 * 1024 * 1024
/** Taille max d'une vidéo choisie (elle est compressée en 720p avant l'envoi) */
export const VIDEO_INPUT_MAX = 600 * 1024 * 1024
/** Plafond d'un fichier joint */
export const FILE_MAX = 20 * 1024 * 1024

const toBlob = (c: HTMLCanvasElement, q: number, type = 'image/jpeg') =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Image illisible'))), type, q))

/** Photo compressée : WebP si le navigateur sait l'encoder (Safari renvoie du PNG à la place), sinon JPEG */
async function encodePhoto(c: HTMLCanvasElement, hd: boolean): Promise<Blob> {
  if (hd) return toBlob(c, HD_QUALITY)
  const webp = await toBlob(c, WEBP_QUALITY, 'image/webp').catch(() => null)
  return webp?.type === 'image/webp' ? webp : toBlob(c, JPEG_QUALITY)
}
/** Canvas ramené à `max` px de côté (copie seulement si besoin) */
function shrink(c: HTMLCanvasElement, max: number) {
  const t = fitSize(c.width, c.height, max)
  if (t.w === c.width && t.h === c.height) return c
  const out = document.createElement('canvas')
  out.width = t.w; out.height = t.h
  const g = out.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(c, 0, 0, t.w, t.h)
  return out
}
const photoMime = (ref: PhotoRef) => ref.v ? safeVideoType(ref.v.m) : ref.t === 'webp' ? 'image/webp' : 'image/jpeg'

export async function loadImage(src: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(src)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
}

/** Taille d'export : côté le plus long ramené à 1600 px */
export function fitSize(w: number, h: number, max = MAX) {
  const s = Math.min(1, max / Math.max(w, h))
  return { w: Math.round(w * s), h: Math.round(h * s) }
}

/** Orientation EXIF d'un JPEG (1 = normale). Les photos prises téléphone tourné ont souvent 3 (à l'envers), 6 ou 8 (de côté). */
export function exifOrientation(buf: ArrayBuffer): number {
  const v = new DataView(buf)
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return 1
  let off = 2
  while (off + 4 < v.byteLength) {
    const marker = v.getUint16(off)
    const len = v.getUint16(off + 2)
    if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) {  // « Exif »
      const t = off + 10
      const le = v.getUint16(t) === 0x4949
      const ifd = t + v.getUint32(t + 4, le)
      const n = v.getUint16(ifd, le)
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12
        if (e + 10 > v.byteLength) break
        if (v.getUint16(e, le) === 0x0112) { const o = v.getUint16(e + 8, le); return o >= 1 && o <= 8 ? o : 1 }
      }
      return 1
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break
    off += 2 + len
  }
  return 1
}

/** Ajoute un bloc EXIF « orientation = o » à un JPEG (sert au test du navigateur) */
function withOrientation(jpeg: Uint8Array, o: number) {
  // APP1 : Exif\0\0 + en-tête TIFF big-endian + 1 entrée (0x0112, SHORT, 1, o)
  const app1 = new Uint8Array([0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8,
    0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0])
  const out = new Uint8Array(jpeg.length + app1.length)
  out.set(jpeg.subarray(0, 2)); out.set(app1, 2); out.set(jpeg.subarray(2), 2 + app1.length)
  return out
}

let exifAuto: Promise<boolean> | null = null
/** Le navigateur redresse-t-il tout seul les photos (EXIF) ? Oui sur Chrome ≥ 81 / Safari ≥ 13.4, pas sur les vieux navigateurs */
export function browserAppliesExif() {
  return exifAuto ??= (async () => {
    try {
      const c = document.createElement('canvas'); c.width = 2; c.height = 1
      const raw = new Uint8Array(await (await toBlob(c, 0.5)).arrayBuffer())
      const img = await loadImage(new Blob([withOrientation(raw, 6) as BlobPart], { type: 'image/jpeg' }))
      return img.naturalWidth === 1
    } catch { return true }
  })()
}

/** Dessine `src` (w × h) dans un canvas en appliquant l'orientation EXIF `o` */
function drawOriented(src: CanvasImageSource, w: number, h: number, o: number) {
  const c = document.createElement('canvas')
  const side = o >= 5
  c.width = side ? h : w; c.height = side ? w : h
  const g = c.getContext('2d')!
  const m: Record<number, [number, number, number, number, number, number]> = {
    2: [-1, 0, 0, 1, w, 0], 3: [-1, 0, 0, -1, w, h], 4: [1, 0, 0, -1, 0, h],
    5: [0, 1, 1, 0, 0, 0], 6: [0, 1, -1, 0, h, 0], 7: [0, -1, -1, 0, h, w], 8: [0, -1, 1, 0, 0, w],
  }
  if (m[o]) g.transform(...m[o])
  g.drawImage(src, 0, 0, w, h)
  return c
}

/**
 * Photo prête à retoucher : redressée (EXIF, même sur un vieux navigateur), ramenée à 1600 px,
 * puis tournée de `quarter` quarts de tour vers la droite (bouton « pivoter » de l'éditeur).
 */
export async function orientedPhoto(file: Blob, quarter = 0, max = MAX): Promise<HTMLCanvasElement> {
  const img = await loadImage(file)
  const o = (await browserAppliesExif()) ? 1 : exifOrientation(await file.slice(0, 128 * 1024).arrayBuffer())
  // dimensions telles que décodées (capteur si le navigateur ignore l'EXIF), ramenées à 1600 px
  const fit = fitSize(img.naturalWidth, img.naturalHeight, max)
  const base = drawOriented(img, fit.w, fit.h, o)
  const q = ((quarter % 4) + 4) % 4
  return q ? drawOriented(base, base.width, base.height, [1, 6, 3, 8][q]) : base
}

/** Petite miniature floue (≈ 1 Ko), stockée chiffrée dans le message : s'affiche avant la photo */
function thumbnail(src: CanvasImageSource, w: number, h: number) {
  const t = fitSize(w, h, 24)
  const c = document.createElement('canvas')
  c.width = t.w; c.height = t.h
  c.getContext('2d')!.drawImage(src, 0, 0, t.w, t.h)
  return c.toDataURL('image/jpeg', 0.5)
}

/** Chiffre la photo et l'envoie ; renvoie la référence à mettre dans le message.
 *  hd = « Qualité d'origine » : définition gardée (HD_MAX), JPEG 0,92 ; sinon 1600 px en WebP (façon WhatsApp).
 *  upsert false : jamais d'écrasement (photos des pense-bêtes, sans droit de modification sur le stockage). */
export async function uploadPhoto(conv: string, clientId: string, source: HTMLCanvasElement, hd = false, upsert = true): Promise<PhotoRef> {
  if (!navigator.onLine) throw new Error('Il faut du réseau pour envoyer une photo.')
  await ready()
  const canvas = shrink(source, hd ? HD_MAX : MAX)
  const blob = await encodePhoto(canvas, hd)
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const { key, data } = sealFile(bytes)
  const path = `${conv}/${clientId}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, new Blob([data as BlobPart]), { contentType: 'application/octet-stream', upsert })
  if (error) throw error
  const ref: PhotoRef = { path, k: key, w: canvas.width, h: canvas.height, th: thumbnail(canvas, canvas.width, canvas.height), ...(blob.type === 'image/webp' ? { t: 'webp' as const } : {}) }
  urls.set(path, URL.createObjectURL(new Blob([bytes as BlobPart], { type: blob.type })))  // déjà en clair ici : pas besoin de la retélécharger
  return ref
}

// Photos chiffrées gardées sur le téléphone (Cache API) : visibles hors ligne et sans retéléchargement.
// Elles restent chiffrées sur le disque (la clé n'est que dans le message). Les plus anciennes partent au-delà de MEDIA_MAX.
export const MEDIA_CACHE = 'media-v1'
const MEDIA_MAX = 400
const cacheKey = (path: string) => `/__media/${path}`
async function sealedBytes(path: string): Promise<Uint8Array | null> {
  const cache = await caches.open(MEDIA_CACHE).catch(() => null)
  const hit = await cache?.match(cacheKey(path)).catch(() => undefined)
  if (hit) return new Uint8Array(await hit.arrayBuffer())
  const { data, error } = await supabase.storage.from(BUCKET).download(path)
  if (error || !data) return null
  const bytes = new Uint8Array(await data.arrayBuffer())
  if (cache && bytes.length < 12 * 1024 * 1024) {  // grosses vidéos : pas gardées sur le téléphone
    cache.put(cacheKey(path), new Response(bytes as BlobPart))
      .then(async () => { const keys = await cache.keys(); for (const k of keys.slice(0, Math.max(0, keys.length - MEDIA_MAX))) await cache.delete(k) })
      .catch(() => { /* stockage plein */ })
  }
  return bytes
}

// Photos déjà déchiffrées pendant la session (adresse locale blob:)
const urls = new Map<string, string>()
const loading = new Map<string, Promise<string | null>>()

export const cachedPhoto = (ref: PhotoRef) => urls.get(ref.path)

/** Télécharge et déchiffre une photo (une seule fois par session) */
export function photoUrl(ref: PhotoRef): Promise<string | null> {
  const hit = urls.get(ref.path)
  if (hit) return Promise.resolve(hit)
  let p = loading.get(ref.path)
  if (!p) {
    p = (async () => {
      await ready()
      const sealed = await sealedBytes(ref.path)
      if (!sealed) return null
      const plain = openFile(sealed, ref.k)
      if (!plain) return null
      const url = URL.createObjectURL(new Blob([plain as BlobPart], { type: photoMime(ref) }))
      urls.set(ref.path, url)
      return url
    })().finally(() => loading.delete(ref.path))
    loading.set(ref.path, p)
  }
  return p
}

/** Photo déchiffrée, en octets (pour l'enregistrer sur le téléphone) */
export async function photoBytes(ref: PhotoRef): Promise<Uint8Array | null> {
  const url = await photoUrl(ref)
  if (!url) return null
  return new Uint8Array(await (await fetch(url)).arrayBuffer())
}

/** Nom de fichier lisible : LePtiGrp-2026-11-30-14h32-ab12.jpg */
export function photoName(ref: PhotoRef, at?: string) {
  const d = at ? new Date(at) : null
  const p = (n: number) => String(n).padStart(2, '0')
  const when = d ? `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}h${p(d.getMinutes())}` : 'photo'
  return `LePtiGrp-${when}-${ref.path.slice(-4)}.${ref.v ? (ref.v.m.includes('webm') ? 'webm' : ref.v.m.includes('quicktime') ? 'mov' : 'mp4') : ref.t === 'webp' ? 'webp' : 'jpg'}`
}

/** Enregistre un fichier (Téléchargements du téléphone) */
export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** Télécharge une photo déchiffrée */
export async function downloadPhoto(ref: PhotoRef, at?: string) {
  const bytes = await photoBytes(ref)
  if (!bytes) throw new Error(ref.v ? 'Vidéo indisponible.' : 'Photo indisponible.')
  saveFile(new Blob([bytes as BlobPart], { type: photoMime(ref) }), photoName(ref, at))
}

/** Plusieurs photos / vidéos d'un coup : déchiffrées ici puis rangées dans un seul .zip (une seule demande de téléchargement) */
export async function downloadPhotosZip(shots: { p: PhotoRef; at: string }[]) {
  const files: ZipEntry[] = []
  for (let i = 0; i < shots.length; i += 4) {
    const batch = await Promise.all(shots.slice(i, i + 4).map((s) => photoBytes(s.p).catch(() => null)))
    batch.forEach((b, j) => { const s = shots[i + j]; if (b) files.push({ name: photoName(s.p, s.at), data: b, date: new Date(s.at) }) })
  }
  if (!files.length) throw new Error('Aucune photo n\'a pu être déchiffrée.')
  const d = new Date(shots[shots.length - 1].at)
  saveFile(zip(files), `LePtiGrp-photos-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`)
  return shots.length - files.length  // nombre d'échecs
}

// ---------- Vidéos ----------

const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/3gpp']
/** Type de vidéo lisible ; tout le reste est traité comme du mp4 (jamais de type choisi par l'expéditeur tel quel) */
const safeVideoType = (m: string) => VIDEO_TYPES.includes(m) ? m : 'video/mp4'

type VideoInfo = { w: number; h: number; d: number; th: string; po: string }
const mb = (n: number) => `${Math.round(n / 1048576)} Mo`
/** Diagnostic (/admin > Plantages) : jamais le contenu, seulement le type, le poids et l'erreur */
const mediaReport = (what: string, file: Blob, extra = '') => reportCrash(new Error(`${what} : ${file.type || 'type ?'}, ${mb(file.size)}${extra ? `, ${extra}` : ''}`), 'media')

/** Image d'attente quand le téléphone ne sait pas afficher la vidéo (elle part quand même, le destinataire saura peut-être la lire) */
function placeholderPoster(w: number, h: number) {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = '#2a2e37'; g.fillRect(0, 0, w, h)
  g.fillStyle = '#ffffffcc'; const r = Math.min(w, h) / 5
  g.beginPath(); g.moveTo(w / 2 - r * 0.6, h / 2 - r); g.lineTo(w / 2 + r, h / 2); g.lineTo(w / 2 - r * 0.6, h / 2 + r); g.closePath(); g.fill()
  return c.toDataURL('image/jpeg', 0.6)
}

/** Durée, taille et image d'aperçu d'une vidéo du téléphone. Ne bloque jamais l'envoi : au pire, aperçu neutre. */
async function probeVideo(file: Blob): Promise<VideoInfo> {
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url
  const neutral = (d = 0): VideoInfo => ({ w: 16, h: 9, d, th: placeholderPoster(32, 18), po: placeholderPoster(240, 135) })
  try {
    const meta = await new Promise<boolean>((res) => { v.onloadedmetadata = () => res(true); v.onerror = () => res(false); setTimeout(() => res(false), 15000) })
    const d = Math.round(isFinite(v.duration) ? v.duration : 0)
    if (!meta || !v.videoWidth) {
      mediaReport('Vidéo pas lue par le téléphone (aperçu)', file, `erreur ${v.error?.code ?? (meta ? 'pas d\'image' : 'délai')}${v.error?.message ? ` ${v.error.message}` : ''}`)
      return neutral(d)
    }
    // une image un peu après le début (souvent noire à 0 s)
    await new Promise<void>((res) => { v.onseeked = () => res(); v.currentTime = Math.min(0.5, (v.duration || 1) / 3); setTimeout(res, 4000) })
    const w = v.videoWidth, h = v.videoHeight
    const snap = (max: number, q: number) => {
      const t = fitSize(w, h, max)
      const c = document.createElement('canvas'); c.width = t.w; c.height = t.h
      c.getContext('2d')!.drawImage(v, 0, 0, t.w, t.h)
      return c.toDataURL('image/jpeg', q)
    }
    try { return { w, h, d, th: snap(24, 0.5), po: snap(240, 0.55) } }
    catch { return { ...neutral(d), w, h } }
  } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url) }
}

const VIDEO_LONG_SIDE = 1280   // 720p
const VIDEO_BITRATE = 1_200_000
/** Vidéo recompressée sur le téléphone (720p, ~1,2 Mbit/s façon WhatsApp, ≈ 10 Mo la minute) avec WebCodecs (rapide).
 *  null si le téléphone ne sait pas faire (format pas décodable, pas d'encodeur) ou si le résultat n'est pas plus léger. */
export async function compressVideo(file: File, onPct?: (pct: number) => void): Promise<File | null> {
  if (typeof VideoEncoder === 'undefined') return null
  try {
    const mb = await loadMediabunny()
    const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS })
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() })
    const conv = await mb.Conversion.init({
      input, output, showWarnings: false,
      video: async (track) => {
        const w = await track.getDisplayWidth(), h = await track.getDisplayHeight()
        const big = Math.max(w, h) > VIDEO_LONG_SIDE
        const size = !big ? {} : w >= h ? { width: VIDEO_LONG_SIDE } : { height: VIDEO_LONG_SIDE }
        // H.264 de préférence (lu partout), sinon ce que le téléphone sait encoder
        const codec = await mb.getFirstEncodableVideoCodec(['avc', 'vp9', 'vp8'], { width: Math.min(w, VIDEO_LONG_SIDE), height: Math.min(h, VIDEO_LONG_SIDE), bitrate: VIDEO_BITRATE })
        return { ...size, codec: codec ?? 'avc', bitrate: VIDEO_BITRATE, forceTranscode: true }
      },
      audio: async () => ({ codec: (await mb.getFirstEncodableAudioCodec(['aac', 'opus'])) ?? 'aac', bitrate: 96_000 }),
    })
    // piste vidéo impossible (format pas décodable, pas d'encodeur) : il ne resterait que le son
    if (!conv.isValid || !conv.utilizedTracks.some((t) => t.isVideoTrack())) {
      mediaReport('Compression rapide impossible', file, conv.discardedTracks.map((t) => `${t.track.type} ${t.reason}`).join(' ; ') || 'invalide')
      return null
    }
    conv.onProgress = (p) => onPct?.(Math.round(p * 100))
    await conv.execute()
    const buf = output.target.buffer
    if (!buf || buf.byteLength >= file.size) return null
    return new File([buf], file.name.replace(/\.[^.]+$/, '') + '.mp4', { type: 'video/mp4' })
  } catch (e) {
    mediaReport('Compression rapide plantée', file, (e as Error)?.message ?? String(e))
    return null
  }
}

/** Plan B : la vidéo est rejouée par le lecteur du téléphone et réenregistrée en 720p (MediaRecorder).
 *  Marche avec tout ce que le téléphone sait lire (HEVC compris), mais prend la durée de la vidéo. */
export async function recordVideo(file: File, onPct?: (pct: number) => void): Promise<File | null> {
  if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) return null
  const types = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
  const type = types.find((t) => MediaRecorder.isTypeSupported(t))
  if (!type) return null
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.playsInline = true; v.preload = 'auto'; v.src = url
  let ac: AudioContext | null = null
  try {
    const ok = await new Promise<boolean>((res) => { v.onloadedmetadata = () => res(true); v.onerror = () => res(false); setTimeout(() => res(false), 15000) })
    if (!ok || !v.videoWidth || !isFinite(v.duration)) { mediaReport('Lecture impossible pour réenregistrer', file, `erreur ${v.error?.code ?? '-'}`); return null }
    const t = fitSize(v.videoWidth, v.videoHeight, VIDEO_LONG_SIDE)
    const w = t.w & ~1, h = t.h & ~1
    const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
    const g = canvas.getContext('2d')!
    const stream = canvas.captureStream(30)
    // le son passe par WebAudio : capté sans sortir du haut-parleur
    try {
      ac = new AudioContext()
      const dest = ac.createMediaStreamDestination()
      ac.createMediaElementSource(v).connect(dest)
      dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr))
      await ac.resume()
    } catch { v.muted = true }
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: VIDEO_BITRATE, audioBitsPerSecond: 96_000 })
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    const stopped = new Promise<void>((res) => { rec.onstop = () => res() })
    let live = true
    const draw = () => {
      if (!live) return
      g.drawImage(v, 0, 0, w, h)
      onPct?.(Math.min(99, Math.round((v.currentTime / v.duration) * 100)))
      requestAnimationFrame(draw)
    }
    rec.start(1000)
    await v.play()
    draw()
    await new Promise<void>((res, rej) => { v.onended = () => res(); v.onerror = () => rej(new Error('lecture interrompue')) })
    live = false
    rec.stop(); await stopped
    const out = new Blob(chunks, { type: type.split(';')[0] })
    if (!out.size || out.size >= file.size) return null
    return new File([out], file.name.replace(/\.[^.]+$/, '') + (type.startsWith('video/mp4') ? '.mp4' : '.webm'), { type: out.type })
  } catch (e) {
    mediaReport('Réenregistrement planté', file, (e as Error)?.message ?? String(e))
    return null
  } finally {
    ac?.close().catch(() => {})
    v.pause(); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url)
  }
}

/** Compresse (si utile), chiffre et envoie la vidéo ; renvoie la référence à mettre dans le message.
 *  onPct : avancement de la compression (0 à 100) ; slow = plan B en cours (prend la durée de la vidéo). */
export async function uploadVideo(conv: string, clientId: string, original: File, onPct?: (pct: number, slow?: boolean) => void, hd = false): Promise<PhotoRef> {
  if (!navigator.onLine) throw new Error('Il faut du réseau pour envoyer une vidéo.')
  if (original.size > VIDEO_INPUT_MAX) throw new Error(`Vidéo trop lourde (${mb(original.size)}). Coupe-la avant de l'envoyer.`)
  // aperçu et durée pris sur l'original (le fichier réenregistré n'a pas toujours sa durée)
  const info = await probeVideo(original)
  let file = original
  // toujours recompressée (façon WhatsApp) sauf toute petite ; « Qualité d'origine » : seulement si elle dépasse 20 Mo.
  // Plan B (réenregistrement, aussi long que la vidéo) seulement si elle est lourde.
  const fast = hd ? original.size > VIDEO_MAX : original.size > 1024 * 1024
  const slow = original.size > (hd ? VIDEO_MAX : 6 * 1024 * 1024)
  if (fast) {
    file = (await compressVideo(original, (p) => onPct?.(p)))
      ?? (slow ? await recordVideo(original, (p) => onPct?.(p, true)) : null)
      ?? original
  }
  if (file.size > VIDEO_MAX) throw new Error(file === original
    ? `Vidéo trop lourde (${mb(file.size)}) : 20 Mo maximum, et ce téléphone n'a pas réussi à la compresser. Coupe-la ou filme en 720p.`
    : `Vidéo trop longue : ${mb(file.size)} même compressée, 20 Mo maximum (environ 1 min 30). Coupe-la en plusieurs morceaux.`)
  await ready()
  const plain = new Uint8Array(await file.arrayBuffer())
  const { key, data } = sealFile(plain)
  const path = `${conv}/${clientId}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, new Blob([data as BlobPart]), { contentType: 'application/octet-stream', upsert: true })
  if (error) throw error
  const m = safeVideoType(file.type)
  urls.set(path, URL.createObjectURL(new Blob([plain as BlobPart], { type: m })))
  return { path, k: key, w: info.w, h: info.h, th: info.th, po: info.po, v: { m, d: info.d, s: file.size } }
}

export const isVideoFile = (f: File) => f.type.startsWith('video/') || /\.(mp4|mov|webm|3gp|m4v)$/i.test(f.name)

/** 1:05 */
export const duration = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

// ---------- Fichiers joints (PDF, billets…) ----------

const fileBlobs = new Map<string, Blob>()

/** Vérifie le type (liste blanche des pièces jointes d'événements), chiffre et envoie le fichier */
export async function uploadChatFile(conv: string, clientId: string, file: File): Promise<FileRef> {
  if (!navigator.onLine) throw new Error('Il faut du réseau pour envoyer un fichier.')
  if (file.size > FILE_MAX) throw new Error('Fichier trop lourd : 20 Mo maximum.')
  const mime = await detectType(file)
  if (!mime) throw new Error('Type de fichier non accepté. Formats possibles : PDF, image, billet Wallet (.pkpass) ou texte.')
  await ready()
  const plain = new Uint8Array(await file.arrayBuffer())
  const { key, data } = sealFile(plain)
  const path = `${conv}/${clientId}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, new Blob([data as BlobPart]), { contentType: 'application/octet-stream', upsert: true })
  if (error) throw error
  fileBlobs.set(path, new Blob([plain as BlobPart], { type: mime }))
  return { path, k: key, n: cleanName(file.name), m: mime, s: file.size }
}

const VOICE_EXT: Record<string, string> = { 'audio/mp4': 'm4a', 'audio/webm': 'webm', 'audio/ogg': 'ogg' }
/** Chiffre et envoie un message vocal (même chemin qu'un fichier joint, plus sa durée et la forme du son) */
export async function uploadVoice(conv: string, clientId: string, v: Voice): Promise<FileRef> {
  if (!navigator.onLine) throw new Error('Il faut du réseau pour envoyer un vocal. Ton enregistrement est gardé : réessaie quand le réseau revient.')
  await ready()
  const plain = new Uint8Array(await v.blob.arrayBuffer())
  const { key, data } = sealFile(plain)
  const path = `${conv}/${clientId}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, new Blob([data as BlobPart]), { contentType: 'application/octet-stream', upsert: true })
  if (error) throw error
  const m = v.blob.type
  fileBlobs.set(path, v.blob)
  return { path, k: key, n: `Message vocal.${VOICE_EXT[m] ?? 'webm'}`, m, s: plain.length, a: { d: v.d, w: v.w } }
}

/** Fichier joint déchiffré */
export async function chatFileBlob(f: FileRef): Promise<Blob> {
  const hit = fileBlobs.get(f.path)
  if (hit) return hit
  await ready()
  const sealed = await sealedBytes(f.path)
  if (!sealed) throw new Error(navigator.onLine ? 'Fichier indisponible.' : 'Hors ligne : fichier pas encore téléchargé.')
  const plain = openFile(sealed, f.k)
  if (!plain) throw new Error('Fichier illisible.')
  const blob = new Blob([plain as BlobPart], { type: f.m })
  fileBlobs.set(f.path, blob)
  return blob
}

export async function saveChatFile(f: FileRef) {
  if (f.a) return saveFile(await chatFileBlob(f), `LePtiGrp-vocal-${f.path.slice(-4)}.${VOICE_EXT[f.m] ?? 'webm'}`)
  saveFile(await chatFileBlob(f), downloadName({ name: f.n, mime: f.m }))
}
