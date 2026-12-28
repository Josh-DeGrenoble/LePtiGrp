/** Messages vocaux : enregistrement au micro (3 min maximum), forme du son, mise au propre du fichier */
import { reportCrash } from './crash'
import { loadMediabunny } from './mediabunny'

/** Durée maximum (choix de Jo) */
export const VOICE_MAX = 180
export const VOICE_BARS = 40
const BITRATE = 32_000  // ≈ 0,24 Mo la minute
const EVERY = 50        // une mesure du volume toutes les 50 ms

export type Voice = { blob: Blob; d: number; w: string }

/** Volumes mesurés (0 à 1) ramenés à `bars` barres, le plus fort en haut : 1 chiffre hexadécimal par barre */
export function waveOf(levels: number[], bars = VOICE_BARS): string {
  if (!levels.length) return '1'.repeat(bars)
  const out = Array.from({ length: bars }, (_, i) => {
    const from = Math.floor((i * levels.length) / bars)
    return Math.max(...levels.slice(from, Math.max(from + 1, Math.floor(((i + 1) * levels.length) / bars))))
  })
  const top = Math.max(...out, 0.02)  // silence complet : barres au minimum, pas du bruit amplifié
  return out.map((x) => Math.max(1, Math.round((x / top) * 15)).toString(16)).join('')
}

const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm']
export const canRecord = () => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/** Phrase claire selon le refus du téléphone */
export function micError(e: unknown): string {
  const n = (e as Error)?.name
  if (n === 'NotAllowedError' || n === 'SecurityError') return "Micro bloqué. Autorise-le pour LePtiGrp dans les réglages du téléphone (Applis > LePtiGrp ou ton navigateur > Autorisations > Micro), puis réessaie."
  if (n === 'NotFoundError') return 'Aucun micro trouvé sur cet appareil.'
  if (n === 'NotReadableError' || n === 'AbortError') return 'Micro déjà utilisé (appel en cours ou autre appli). Réessaie ensuite.'
  return "L'enregistrement n'a pas pu démarrer."
}

export type Recording = {
  /** secondes écoulées */
  time: () => number
  /** volumes mesurés depuis le début (0 à 1) */
  levels: number[]
  /** termine et renvoie le vocal (null : rien d'enregistré) */
  stop: () => Promise<Voice | null>
  /** abandonne tout et libère le micro */
  cancel: () => void
}

/** Démarre l'enregistrement (demande l'accès au micro la première fois). onEnd : coupé par le téléphone (appel, micro retiré). */
export async function startRecording(onEnd: () => void): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
  let ac: AudioContext | null = null
  let timer = 0
  let lock: { release(): Promise<void> } | null = null
  let released = false
  const release = () => {
    released = true
    clearInterval(timer)
    stream.getTracks().forEach((t) => { t.onended = null; t.stop() })
    ac?.close().catch(() => {}); ac = null
    lock?.release().catch(() => {}); lock = null
  }
  try {
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t))
    const rec = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: BITRATE })
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    const stopped = new Promise<void>((res) => { rec.onstop = () => res(); rec.onerror = () => res() })
    const levels: number[] = []
    // la forme du son est un plus : sans WebAudio, l'enregistrement marche quand même
    try {
      ac = new AudioContext()
      const an = ac.createAnalyser(); an.fftSize = 1024
      ac.createMediaStreamSource(stream).connect(an)
      void ac.resume()
      const buf = new Float32Array(an.fftSize)
      timer = window.setInterval(() => {
        an.getFloatTimeDomainData(buf)
        let sum = 0
        for (const x of buf) sum += x * x
        levels.push(Math.min(1, Math.sqrt(sum / buf.length) * 3))
      }, EVERY)
    } catch { /* pas de barres */ }
    rec.start(1000)
    const t0 = performance.now()
    let end = 0
    const time = () => Math.min(VOICE_MAX, ((end || performance.now()) - t0) / 1000)
    stream.getAudioTracks().forEach((t) => { t.onended = onEnd })
    // l'écran reste allumé : en veille, le téléphone couperait le micro
    ;(navigator as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen')
      .then((l) => { if (released) void l.release(); else lock = l }).catch(() => {})
    return {
      time, levels,
      stop: async () => {
        end ||= performance.now()
        if (rec.state !== 'inactive') rec.stop()
        await stopped
        release()
        const raw = new Blob(chunks, { type: baseType(rec.mimeType || type || '') })
        if (!raw.size) return null
        return { blob: await tidy(raw), d: Math.round(time() * 10) / 10, w: waveOf(levels) }
      },
      cancel: () => { rec.ondataavailable = null; if (rec.state !== 'inactive') rec.stop(); release() },
    }
  } catch (e) { release(); throw e }
}

const baseType = (m: string) => { const t = m.split(';')[0].toLowerCase(); return t === 'audio/mp4' || t === 'audio/ogg' ? t : 'audio/webm' }

/** Fichier du micro remis au propre : en AAC si le téléphone sait faire (lu partout, iPhone compris), avec sa durée
 *  et ses repères (sans eux, impossible d'avancer dans le vocal). En cas de souci, l'enregistrement part tel quel. */
async function tidy(raw: Blob): Promise<Blob> {
  try {
    const mb = await loadMediabunny()
    const input = new mb.Input({ source: new mb.BlobSource(raw), formats: mb.ALL_FORMATS })
    const track = await input.getPrimaryAudioTrack()
    if (!track) return raw
    const codec = await track.getCodec()
    const aac = codec === 'aac' || await mb.canEncodeAudio('aac', { numberOfChannels: 1, sampleRate: 48000, bitrate: BITRATE })
    const mp4 = aac || raw.type === 'audio/mp4'
    const output = new mb.Output({ format: mp4 ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(), target: new mb.BufferTarget() })
    const conv = await mb.Conversion.init({ input, output, showWarnings: false, audio: aac && codec !== 'aac' ? { codec: 'aac', bitrate: BITRATE, numberOfChannels: 1, sampleRate: 48000 } : {} })
    if (!conv.isValid) return raw
    await conv.execute()
    const buf = output.target.buffer
    return buf?.byteLength ? new Blob([buf], { type: mp4 ? 'audio/mp4' : 'audio/webm' }) : raw
  } catch (e) {
    if (navigator.onLine) reportCrash(new Error(`Vocal pas remis au propre : ${raw.type}, ${(e as Error)?.message ?? e}`), 'media')
    return raw
  }
}
