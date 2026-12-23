import { useEffect, useRef, useState } from 'react'
import { IconSpeaker, IconStop } from './Icons'
import { notify } from './Dialog'
import { speak, warmVoices } from '../lib/speak'

const NO_VOICE = /android/i.test(navigator.userAgent)
  ? "Pas de voix française installée sur ton téléphone. Dans les paramètres Android, cherche « Synthèse vocale », puis installe les données vocales en français."
  : "Pas de voix française installée sur cet appareil. Ajoute-en une dans ses réglages de synthèse vocale. (Les voix en ligne ne sont pas utilisées, pour garder tes messages privés.)"

/** Ligne « Écouter » du menu d'un message ; la lecture s'arrête quand le menu se ferme ou que l'appli passe derrière. */
export function ListenRow({ text }: { text: string }) {
  const [on, setOn] = useState(false)
  const stopRef = useRef<(() => void) | null>(null)
  const stop = () => { stopRef.current?.(); stopRef.current = null; setOn(false) }
  useEffect(() => {
    warmVoices()
    const hide = () => { if (document.hidden) stop() }
    document.addEventListener('visibilitychange', hide)
    return () => { document.removeEventListener('visibilitychange', hide); stopRef.current?.() }
  }, [])
  // écran gardé allumé pendant un long message : sinon il s'éteint et coupe la lecture
  useEffect(() => {
    if (!on) return
    const lock = navigator.wakeLock?.request('screen').catch(() => null)
    return () => { void lock?.then((l) => l?.release()).catch(() => {}) }
  }, [on])
  const start = () => {
    setOn(true)
    stopRef.current = speak(text, (why) => {
      stopRef.current = null
      setOn(false)
      if (why === 'no-voice') notify(NO_VOICE)
      if (why === 'error') notify("La lecture n'a pas marché. Réessaie.")
    })
  }
  return (
    <button className="mm-row" onClick={on ? stop : start}>
      {on ? <IconStop size={20} /> : <IconSpeaker size={20} />}<span>{on ? 'Arrêter la lecture' : 'Écouter'}</span>
    </button>
  )
}
