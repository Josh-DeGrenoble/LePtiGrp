import { useCallback, useEffect, useRef, useState } from 'react'
import { canRecord, micError, startRecording, VOICE_MAX, type Recording, type Voice } from '../lib/voice'
import { useBackClose } from '../lib/backClose'
import { voiceTime } from '../lib/format'
import { errMsg } from '../lib/supabase'
import { notify } from './Dialog'
import { IconSend, IconRecStop, IconTrash } from './Icons'
import { pauseVoices, VoicePlayer } from './Voice'

const LIVE = 36        // barres affichées pendant l'enregistrement
const TOO_SHORT = 0.7  // appui par erreur

/** Remplace la zone de saisie : enregistre dès l'ouverture ; carré = réécouter, avion = envoyer, corbeille = jeter */
export function VoiceRecorder({ onClose, onSend }: { onClose: () => void; onSend: (v: Voice) => Promise<void> }) {
  const [phase, setPhase] = useState<'start' | 'rec' | 'busy' | 'review' | 'sending'>('start')
  const [time, setTime] = useState(0)
  const [voice, setVoice] = useState<Voice | null>(null)
  const [full, setFull] = useState(false)
  const rec = useRef<Recording | null>(null)
  const alive = useRef(true)
  const close = useRef(onClose)
  close.current = onClose

  const send = async (v: Voice) => {
    setPhase('sending')
    // échec (réseau, stockage plein) : l'enregistrement reste là, prêt à être renvoyé
    try { await onSend(v) } catch (e) { if (alive.current) { setVoice(v); setPhase('review') } notify(errMsg(e)) }
  }
  /** Fin de l'enregistrement ; `then` : envoyer directement, ou réécouter d'abord. rec vidé = une seule fois. */
  const finish = async (then: 'send' | 'review') => {
    const r = rec.current
    if (!r) return
    rec.current = null
    const short = r.time() < TOO_SHORT
    if (short) { r.cancel(); close.current(); return }
    setPhase('busy')
    const v = await r.stop().catch(() => null)
    if (!alive.current) return
    if (!v) { notify("Rien n'a été enregistré. Réessaie."); close.current(); return }
    if (then === 'send') return send(v)
    setVoice(v); setPhase('review')
  }
  const finishRef = useRef(finish)
  finishRef.current = finish

  useEffect(() => {
    let gone = false
    alive.current = true
    pauseVoices()
    if (!canRecord()) { notify('Ce navigateur ne sait pas enregistrer de vocal. Mets-le à jour ou essaie avec Chrome.'); close.current(); return }
    startRecording(() => finishRef.current('review')).then((r) => {
      if (gone) return r.cancel()
      rec.current = r
      navigator.vibrate?.(15)
      setPhase('rec')
    }, (e) => { if (!gone) { notify(micError(e)); close.current() } })
    return () => { gone = true; alive.current = false; rec.current?.cancel(); rec.current = null }
  }, [])

  useEffect(() => {
    if (phase !== 'rec') return
    const t = setInterval(() => {
      const s = rec.current?.time() ?? 0
      setTime(s)
      if (s >= VOICE_MAX) { setFull(true); finishRef.current('review') }
    }, 100)
    // appli quittée ou écran éteint : le micro serait coupé, on garde ce qui est déjà dit
    const hide = () => { if (document.visibilityState === 'hidden') finishRef.current('review') }
    document.addEventListener('visibilitychange', hide)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', hide) }
  }, [phase])

  // retour du téléphone : arrête d'abord (rien n'est perdu), puis ferme
  useBackClose(phase === 'rec', () => finish('review'))
  useBackClose(phase === 'review', onClose)

  const load = useCallback(async () => voice!.blob, [voice])
  const left = Math.ceil(VOICE_MAX - time)
  const live = rec.current?.levels.slice(-LIVE) ?? []
  const working = phase === 'busy' || phase === 'sending'
  return <>
    {full && phase === 'review' && <p className="voice-full pop-in">3 min maximum : l'enregistrement s'est arrêté.</p>}
    <div className="composer voice-bar">
      <button className="icon-btn voice-trash" onClick={onClose} disabled={working} aria-label="Jeter l'enregistrement"><IconTrash size={22} /></button>
      {voice && phase !== 'busy' ? <VoicePlayer load={load} d={voice.d} w={voice.w} />
        : <div className="voice-live" role="timer" aria-label="Enregistrement en cours">
            <span className={`voice-dot${phase === 'rec' ? ' on' : ''}`} aria-hidden />
            <span className="voice-time">{voiceTime(time)}</span>
            <span className="voice-wave live" aria-hidden>{Array.from({ length: LIVE }, (_, i) => {
              const x = live[i - (LIVE - live.length)] ?? 0
              return <i key={i} style={{ height: `${Math.max(10, Math.min(100, x * 130))}%` }} />
            })}</span>
            {phase === 'start' ? <span className="voice-left">Micro…</span> : left <= 15 && phase === 'rec' ? <span className="voice-left hot">{left} s</span> : null}
          </div>}
      {(phase === 'rec' || phase === 'start') && <button className="icon-btn voice-stop" onClick={() => finish('review')} disabled={phase === 'start'} aria-label="Arrêter et réécouter"><IconRecStop size={20} /></button>}
      <button className="send" disabled={phase === 'start' || working} onClick={() => { if (phase === 'rec') finish('send'); else if (voice) { pauseVoices(); send(voice) } }}
        aria-label="Envoyer le vocal">{working ? <span className="spinner" aria-hidden /> : <IconSend />}</button>
    </div>
  </>
}
