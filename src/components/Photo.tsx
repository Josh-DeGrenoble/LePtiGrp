import { useEffect, useRef, useState } from 'react'
import { cachedPhoto, photoUrl, downloadPhoto, duration, type PhotoRef } from '../lib/media'
import { IconBack, IconClose, IconDownload, IconPlay } from './Icons'
import { notify } from './Dialog'
import { useBackClose } from '../lib/backClose'

/** Photo déchiffrée à la volée ; miniature floue en attendant */
export function Photo({ photo, onOpen, square, more }: { photo: PhotoRef; onOpen?: () => void; square?: boolean; more?: number }) {
  // vidéo : seulement son image d'aperçu (la vidéo n'est téléchargée qu'à l'ouverture)
  const [url, setUrl] = useState(() => photo.v ? photo.po ?? null : cachedPhoto(photo) ?? null)
  const [failed, setFailed] = useState(false)
  // Téléchargée et déchiffrée seulement à l'approche de l'écran (pas toutes les photos du fil d'un coup)
  const box = useRef<HTMLButtonElement>(null)
  const near = useNear(box, !url && !photo.v)
  useEffect(() => {
    let alive = true
    if (near && !url && !failed && !photo.v) photoUrl(photo).then((u) => { if (!alive) return; if (u) setUrl(u); else setFailed(true) }).catch(() => alive && setFailed(true))
    return () => { alive = false }
  }, [photo, url, failed, near])
  // Retour du réseau : on retente
  useEffect(() => {
    if (!failed) return
    const retry = () => setFailed(false)
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [failed])
  return (
    <button ref={box} type="button" className={`photo${square ? ' square' : ''}`} onClick={(e) => { e.stopPropagation(); onOpen?.() }}
      style={square ? undefined : { aspectRatio: `${photo.w} / ${photo.h}` }} aria-label={photo.v ? 'Voir la vidéo' : 'Voir la photo'}>
      <img src={url ?? photo.th} className={url ? '' : 'blur'} alt="" draggable={false} />
      {photo.v && <span className="video-badge"><IconPlay size={14} />{duration(photo.v.d)}</span>}
      {!!more && <span className="grid-more">+{more}</span>}
      {failed && <span className="photo-failed">{navigator.onLine ? '🔒 Photo indisponible' : 'Hors ligne : photo pas encore téléchargée'}</span>}
    </button>
  )
}

/** Une photo de la visionneuse : nette dès qu'elle est déchiffrée. Vidéo : chargée et lue seulement quand elle est affichée */
function Slide({ photo, active }: { photo: PhotoRef | undefined; active: boolean }) {
  const [url, setUrl] = useState<string | null>(() => (photo ? cachedPhoto(photo) ?? null : null))
  const load = !!photo && (!photo.v || active)
  const [bad, setBad] = useState(false)  // vidéo que ce téléphone ne sait pas lire
  useEffect(() => {
    if (!photo || !load) return
    let alive = true
    setUrl(cachedPhoto(photo) ?? null)
    photoUrl(photo).then((u) => alive && setUrl(u)).catch(() => {})
    return () => { alive = false }
  }, [photo?.path, load]) // eslint-disable-line react-hooks/exhaustive-deps
  if (photo?.v) return <div className="lb-slide">
    {active && url && bad
      ? <div className="lb-video-wait"><img src={photo.po ?? photo.th} alt="" draggable={false} /><span className="lb-video-bad">Ce téléphone ne sait pas lire cette vidéo. Télécharge-la pour l'ouvrir avec une autre appli.</span></div>
      : active && url
      ? <video src={url} poster={photo.po} controls autoPlay playsInline onError={() => setBad(true)} onClick={(e) => e.stopPropagation()} onTouchStart={(e) => { if (e.touches[0].clientY > window.innerHeight - 90) e.stopPropagation() }} />
      : <div className="lb-video-wait"><img src={photo.po ?? photo.th} alt="" draggable={false} />{active && <span className="spinner" aria-label="Chargement de la vidéo" />}</div>}
  </div>
  return <div className="lb-slide">{photo && <img src={url ?? photo.th} className={url ? '' : 'blur'} alt="" draggable={false} onClick={(e) => e.stopPropagation()} />}</div>
}

const EASE = 'transform .32s cubic-bezier(.22,.8,.3,1)'

/**
 * Plein écran. Avec `photos` : carrousel, la photo suit le doigt (voisines visibles), passe à la suivante
 * au-delà d'un tiers de l'écran ou d'un geste vif, sinon revient en place. Flèches du clavier aussi.
 */
export function Lightbox({ photo, photos, onClose, dateOf }: { photo: PhotoRef | null; photos?: PhotoRef[]; onClose: () => void; dateOf?: (p: PhotoRef) => string | undefined }) {
  const list = photos?.length ? photos : photo ? [photo] : []
  useBackClose(!!photo, onClose)
  const [idx, setIdx] = useState(0)
  const [dx, setDx] = useState(0)
  const [dy, setDy] = useState(0)  // balayage vertical : vers le bas = fermer
  const [anim, setAnim] = useState(false)  // transition en cours (glissement fini ou retour en place)
  const touch = useRef<{ x: number; y: number; t: number; dir: 'h' | 'v' | null } | null>(null)
  const pending = useRef(0)  // -1 / +1 : changement de photo à faire à la fin de l'animation
  const closing = useRef(false)  // glissée vers le bas : on ferme à la fin de l'animation
  useEffect(() => {
    if (photo) { setIdx(Math.max(0, list.findIndex((p) => p.path === photo.path))); setDx(0); setDy(0); setAnim(false); closing.current = false }
  }, [photo]) // eslint-disable-line react-hooks/exhaustive-deps

  const w = () => window.innerWidth
  const slide = (d: number) => {
    const target = idx + d
    if (d && (target < 0 || target >= list.length)) d = 0
    pending.current = d
    setAnim(true); setDx(d ? -d * w() : 0)
  }
  const done = () => {
    if (!anim) return
    if (closing.current) { closing.current = false; setAnim(false); setDy(0); onClose(); return }
    const d = pending.current
    pending.current = 0
    if (d) setIdx((i) => i + d)
    setAnim(false); setDx(0); setDy(0)
  }
  useEffect(() => {
    if (!photo) return
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') slide(1)
      if (e.key === 'ArrowLeft') slide(-1)
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }) // eslint-disable-line react-hooks/exhaustive-deps
  if (!photo || !list.length) return null

  const onTouchStart = (e: React.TouchEvent) => {
    if (anim || e.touches.length > 1) return
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dir: null }
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const t = touch.current
    if (!t || e.touches.length > 1) return
    const x = e.touches[0].clientX - t.x, y = e.touches[0].clientY - t.y
    if (!t.dir) { if (Math.hypot(x, y) < 10) return; t.dir = Math.abs(x) > Math.abs(y) * 1.2 ? 'h' : 'v' }
    if (t.dir === 'v') { setDy(y > 0 ? y : y * 0.25); return }  // vers le haut : simple résistance
    // au bord de la liste : résistance élastique
    const edge = (x > 0 && idx === 0) || (x < 0 && idx === list.length - 1)
    setDx(edge ? x * 0.25 : x)
  }
  const onTouchEnd = () => {
    const t = touch.current
    touch.current = null
    if (!t || !t.dir) return
    if (t.dir === 'v') {
      const vy = dy / Math.max(1, Date.now() - t.t)
      if (dy > window.innerHeight * 0.18 || (vy > 0.5 && dy > 40)) { closing.current = true; setAnim(true); setDy(window.innerHeight) }
      else { setAnim(true); setDy(0) }
      return
    }
    const speed = Math.abs(dx) / Math.max(1, Date.now() - t.t)  // px/ms
    const far = Math.abs(dx) > w() * 0.33 || (speed > 0.6 && Math.abs(dx) > 50)
    slide(far ? (dx < 0 ? 1 : -1) : 0)
  }

  const track = { transform: `translate(calc(-100% + ${dx}px), ${dy}px)`, transition: anim ? EASE : 'none' }
  // le fond s'éclaircit à mesure que la photo descend
  const fade = Math.max(0, 1 - Math.abs(dy) / (window.innerHeight * 0.6))
  return (
    <div className="lightbox" style={{ background: `rgba(0,0,0,${(0.93 * fade).toFixed(3)})` }} onClick={onClose} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
      <div className="lb-track" style={track} onTransitionEnd={done}>
        {[idx - 1, idx, idx + 1].map((i) => <Slide key={list[i]?.path ?? `vide${i - idx}`} photo={list[i]} active={i === idx && !anim} />)}
      </div>
      <button className="pe-btn lb-close" onClick={onClose} aria-label="Fermer"><IconClose size={22} /></button>
      <button className="pe-btn lb-save" aria-label={list[idx]?.v ? 'Télécharger la vidéo' : 'Télécharger la photo'} onClick={(e) => {
        e.stopPropagation()
        const p = list[idx]
        if (p) downloadPhoto(p, dateOf?.(p)).catch((err: Error) => notify(err.message))
      }}><IconDownload size={22} /></button>
      {list.length > 1 && <>
        {idx > 0 && <button className="pe-btn lb-nav prev" onClick={(e) => { e.stopPropagation(); slide(-1) }} aria-label="Photo précédente"><IconBack size={22} /></button>}
        {idx < list.length - 1 && <button className="pe-btn lb-nav next" onClick={(e) => { e.stopPropagation(); slide(1) }} aria-label="Photo suivante"><IconBack size={22} /></button>}
        <div className="lb-count">{idx + 1} / {list.length}</div>
      </>}
    </div>
  )
}

/** Vrai dès que l'élément arrive à moins d'un écran et demi de la zone visible (puis le reste) */
function useNear(ref: React.RefObject<HTMLElement | null>, watch: boolean) {
  const [near, setNear] = useState(() => !watch || typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (near || !watch || !ref.current) return
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setNear(true); io.disconnect() } }, { root: ref.current.closest('.content'), rootMargin: '150% 0px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [near, watch, ref])
  return near
}
