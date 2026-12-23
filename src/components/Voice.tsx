import { useCallback, useEffect, useRef, useState } from 'react'
import { chatFileBlob, type FileRef } from '../lib/media'
import { voiceTime } from '../lib/format'
import { errMsg } from '../lib/supabase'
import { notify } from './Dialog'
import { IconPause, IconPlay } from './Icons'

// Un seul vocal à la fois : en lancer un met l'autre en pause
let playing: HTMLAudioElement | null = null
export const pauseVoices = () => { playing?.pause(); playing = null }

const RATES = [1, 1.5, 2]
const RATE = 'voice-rate'
const savedRate = () => { try { const r = Number(localStorage.getItem(RATE)); return RATES.includes(r) ? r : 1 } catch { return 1 } }

/** Forme du son ; `at` (0 à 1) = part déjà écoutée */
export function Wave({ w, at }: { w: string; at: number }) {
  return <span className="voice-wave" aria-hidden>{[...w].map((c, i) =>
    <i key={i} className={(i + 0.5) / w.length <= at ? 'on' : undefined} style={{ height: `${Math.max(12, (parseInt(c, 16) / 15) * 100)}%` }} />)}</span>
}

/** Lecteur : lecture / pause, toucher la forme du son pour avancer, durée, vitesse (gardée d'un vocal à l'autre) */
export function VoicePlayer({ load, d, w }: { load: () => Promise<Blob>; d: number; w: string }) {
  const audio = useRef<HTMLAudioElement | null>(null)
  const url = useRef<string | null>(null)
  const alive = useRef(true)
  const opening = useRef(false)
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pos, setPos] = useState(0)
  const [rate, setRate] = useState(savedRate)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      const a = audio.current
      if (a) { a.pause(); a.removeAttribute('src'); a.load(); if (playing === a) playing = null; audio.current = null }
      if (url.current) { URL.revokeObjectURL(url.current); url.current = null }
    }
  }, [])
  // position fluide pendant la lecture (timeupdate n'arrive que 4 fois par seconde)
  useEffect(() => {
    if (!on) return
    let raf = 0
    const step = () => { if (audio.current) setPos(audio.current.currentTime); raf = requestAnimationFrame(step) }
    step()
    return () => cancelAnimationFrame(raf)
  }, [on])

  const element = useCallback(async () => {
    if (audio.current) return audio.current
    const a = new Audio()
    const blob = await load()
    if (!alive.current) return null
    url.current = URL.createObjectURL(blob)
    a.preload = 'auto'; a.src = url.current
    a.onplay = () => setOn(true)
    a.onpause = () => setOn(false)
    a.onended = () => { setOn(false); setPos(0); a.currentTime = 0 }
    return audio.current = a
  }, [load])

  const play = async (from?: number) => {
    if (opening.current) return
    opening.current = true
    const t = setTimeout(() => setBusy(true), 150)  // déjà sur le téléphone : pas de clignotement
    try {
      const a = await element()
      if (!a) return
      if (playing && playing !== a) playing.pause()
      playing = a
      if (from !== undefined) { a.currentTime = from; setPos(from) }
      a.defaultPlaybackRate = a.playbackRate = savedRate(); setRate(savedRate())
      await a.play()
    } catch (e) {
      // AbortError : mis en pause pendant le démarrage, rien d'anormal
      if ((e as Error)?.name === 'AbortError') return
      notify((e as Error)?.name === 'NotSupportedError' ? "Ce téléphone ne sait pas lire ce vocal. Mets-le à jour, ou télécharge le vocal (appui long)." : errMsg(e))
    } finally { clearTimeout(t); opening.current = false; if (alive.current) setBusy(false) }
  }
  const toggle = () => { if (on) audio.current?.pause(); else void play() }
  const seek = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    // clavier : pas de position de clic, on lance ou met en pause
    if (!e.detail) return toggle()
    void play(Math.min(Math.max(0, (e.clientX - r.left) / r.width) * d, Math.max(0, d - 0.2)))
  }
  const faster = () => {
    const r = RATES[(RATES.indexOf(rate) + 1) % RATES.length]
    try { localStorage.setItem(RATE, String(r)) } catch { /* rien */ }
    setRate(r)
    if (audio.current) audio.current.defaultPlaybackRate = audio.current.playbackRate = r
  }
  const started = on || pos > 0
  return (
    <div className="voice">
      <button type="button" className="voice-play" onClick={toggle} aria-label={on ? 'Pause' : `Écouter le vocal (${voiceTime(d)})`}>
        {busy ? <span className="spinner" aria-hidden /> : on ? <IconPause size={20} /> : <IconPlay size={20} />}</button>
      <button type="button" className="voice-seek" onClick={seek} aria-label="Avancer dans le vocal"><Wave w={w} at={started ? pos / d : 0} /></button>
      <span className="voice-time">{voiceTime(started ? Math.min(pos, d) : d)}</span>
      {started && <button type="button" className="voice-rate" onClick={faster} aria-label={`Vitesse ×${rate}`}>×{String(rate).replace('.', ',')}</button>}
    </div>
  )
}

/** Message vocal dans une bulle : téléchargé et déchiffré à la première écoute */
export function VoiceCard({ f }: { f: FileRef }) {
  const load = useCallback(() => chatFileBlob(f), [f])
  return <VoicePlayer load={load} d={f.a!.d} w={f.a!.w} />
}
