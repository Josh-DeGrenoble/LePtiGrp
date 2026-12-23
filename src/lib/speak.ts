/**
 * Lecture à voix haute d'un message avec la voix du téléphone (Web Speech API).
 * Les messages sont chiffrés : on n'utilise QUE les voix annoncées locales (localService), jamais une voix en ligne
 * du navigateur, qui enverrait le texte déchiffré à un serveur. Pas de voix locale en français = pas de lecture.
 * ⚠ Chrome Android annonce toutes ses voix comme locales : là, c'est le moteur vocal choisi dans Android qui décide.
 */
export const canSpeak = () => typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined'

type Voice = Pick<SpeechSynthesisVoice, 'lang' | 'localService' | 'default'>
const langOf = (v: Voice) => v.lang.replace('_', '-').toLowerCase()  // Android écrit fr_FR

/** Voix locale en français, celle de France et celle par défaut d'abord */
export function pickVoice<V extends Voice>(voices: V[]): V | undefined {
  const score = (v: V) => (langOf(v) === 'fr-fr' ? 2 : 0) + (v.default ? 1 : 0)
  return voices.filter((v) => v.localService && /^fr(-|$)/.test(langOf(v))).sort((a, b) => score(b) - score(a))[0]
}

/** Texte agréable à entendre : pas d'adresse web épelée, pas d'arobase, smiley répété lu une seule fois */
export function speakable(text: string) {
  return text
    .replace(/\b(?:https?:\/\/|www\.)[^\s<>"]+/gi, 'lien')
    .replace(/(^|[\s(])@(?=[\p{L}\d])/gu, '$1')
    .replace(/(\p{Extended_Pictographic}(?:\u{FE0F}|\p{Emoji_Modifier})*)(?:\s*\1)+/gu, '$1')
    .trim()
}

/** Découpe en morceaux courts (fin de phrase, sinon espace) : les moteurs vocaux coupent ou refusent les longs textes */
export function chunks(text: string, max = 200): string[] {
  const out: string[] = []
  for (let line of text.split(/\n+/)) {
    line = line.trim()
    while (line.length > max) {
      const head = line.slice(0, max)
      const end = Math.max(...['. ', '! ', '? ', '… '].map((s) => head.lastIndexOf(s)))
      let at = end > 0 ? end + 1 : head.lastIndexOf(' ')
      if (at <= 0) at = /[\uD800-\uDBFF]$/.test(head) ? max - 1 : max  // ne pas couper un smiley en deux
      out.push(line.slice(0, at).trim())
      line = line.slice(at).trim()
    }
    if (line) out.push(line)
  }
  return out
}

/** Chrome charge la liste des voix après coup : vide au premier appel */
function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  const now = speechSynthesis.getVoices()
  if (now.length) return Promise.resolve(now)
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(t)
      speechSynthesis.removeEventListener?.('voiceschanged', done)
      resolve(speechSynthesis.getVoices())
    }
    const t = setTimeout(done, 1500)
    speechSynthesis.addEventListener?.('voiceschanged', done)
  })
}
/** À l'ouverture du menu, pour que la lecture parte dès qu'on touche « Écouter » */
export const warmVoices = () => { if (canSpeak()) speechSynthesis.getVoices() }

/** Morceau en cours, gardé en vie : sinon Chrome peut oublier d'appeler onend */
const playing = new Set<SpeechSynthesisUtterance>()

export type SpeakEnd = 'done' | 'no-voice' | 'error'

/** Lit le texte ; renvoie de quoi l'arrêter. `onEnd` n'est pas appelé si on l'arrête soi-même. */
export function speak(text: string, onEnd: (why: SpeakEnd) => void): () => void {
  let live = true
  const finish = (why: SpeakEnd) => { if (live) { live = false; playing.clear(); onEnd(why) } }
  const parts = chunks(speakable(text))
  const start = (voices: SpeechSynthesisVoice[]) => {
    if (!live) return
    const voice = pickVoice(voices)
    if (!voice) return finish('no-voice')
    const next = (i: number) => {
      if (!live) return
      if (i >= parts.length) return finish('done')
      const u = new SpeechSynthesisUtterance(parts[i])
      playing.clear()
      playing.add(u)
      u.voice = voice
      u.lang = voice.lang.replace('_', '-')
      u.onend = () => next(i + 1)
      u.onerror = () => finish('error')
      speechSynthesis.speak(u)
    }
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel()
    next(0)
  }
  // voix déjà là : départ immédiat, dans le geste (exigé par iPhone)
  const ready = speechSynthesis.getVoices()
  if (ready.length) start(ready)
  else void loadVoices().then(start)
  return () => { if (live) { live = false; playing.clear(); speechSynthesis.cancel() } }
}
