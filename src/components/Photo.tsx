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
function Slide({ photo, active, zoom, imgRef }: { photo: PhotoRef | undefined; active: boolean; zoom?: Zoom & { anim: boolean }; imgRef?: React.RefObject<HTMLImageElement | null> }) {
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
  const zs = zoom && zoom.s !== 1 || zoom?.anim
    ? { transform: `translate(${zoom!.x}px, ${zoom!.y}px) scale(${zoom!.s})`, transition: zoom!.anim ? 'transform .25s ease-out' : 'none' } : undefined
  return <div className="lb-slide">{photo && <img ref={imgRef} src={url ?? photo.th} className={url ? '' : 'blur'} alt="" draggable={false} style={zs} onClick={(e) => e.stopPropagation()} />}</div>
}

type Zoom = { s: number; x: number; y: number }
const NOZOOM: Zoom = { s: 1, x: 0, y: 0 }
const MAXZOOM = 5

const EASE = 'transform .32s cubic-bezier(.22,.8,.3,1)'
const T0 = (e: React.TouchEvent) => ({ x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY })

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
  // Zoom de la photo affichée (le zoom natif est bloqué dans l'appli) : pincer, double appui, molette.
  // Zoomée, le glisser déplace la photo (ni changement de photo, ni fermeture) ; double appui = retour.
  const [z, setZ] = useState<Zoom & { anim: boolean }>({ ...NOZOOM, anim: false })
  const img = useRef<HTMLImageElement>(null)
  const g = useRef<{ mode: 'pinch' | 'pan' | null; d: number; qx: number; qy: number; px: number; py: number } & Zoom>({ mode: null, d: 0, qx: 0, qy: 0, px: 0, py: 0, ...NOZOOM })
  const tap = useRef<{ x: number; y: number; t: number; last: number; lx: number; ly: number }>({ x: 0, y: 0, t: 0, last: 0, lx: 0, ly: 0 })
  useEffect(() => {
    if (photo) { setIdx(Math.max(0, list.findIndex((p) => p.path === photo.path))); setDx(0); setDy(0); setAnim(false); closing.current = false }
  }, [photo]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setZ({ ...NOZOOM, anim: false }); g.current.mode = null }, [idx, photo])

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

  const zoomable = !list[idx]?.v
  // centre de la photo sans déplacement (le scale garde le centre en place) et sa taille à l'échelle 1
  const base = (cur: Zoom) => {
    const r = img.current?.getBoundingClientRect()
    if (!r) return { cx: window.innerWidth / 2, cy: window.innerHeight / 2, bw: window.innerWidth, bh: window.innerHeight }
    return { cx: r.left + r.width / 2 - cur.x, cy: r.top + r.height / 2 - cur.y, bw: r.width / cur.s, bh: r.height / cur.s }
  }
  // la photo ne quitte pas l'écran : on ne déplace que ce qui dépasse
  const bound = (v: Zoom, b = base(z)): Zoom => {
    if (v.s <= 1) return NOZOOM
    const mx = Math.max(0, (b.bw * v.s - window.innerWidth) / 2), my = Math.max(0, (b.bh * v.s - window.innerHeight) / 2)
    return { s: v.s, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) }
  }
  const zoomAt = (s: number, px: number, py: number, from: Zoom, anim: boolean) => {
    const b = base(from)
    const qx = (px - b.cx - from.x) / from.s, qy = (py - b.cy - from.y) / from.s  // point de la photo sous le doigt : il y reste
    s = Math.min(MAXZOOM, Math.max(1, s))
    setZ({ ...bound({ s, x: px - b.cx - s * qx, y: py - b.cy - s * qy }, b), anim })
  }
  const startGesture = (e: React.TouchEvent) => {
    const t = e.touches, G = g.current
    Object.assign(G, { s: z.s, x: z.x, y: z.y })
    if (t.length >= 2) {
      const mx = (t[0].clientX + t[1].clientX) / 2, my = (t[0].clientY + t[1].clientY) / 2, b = base(z)
      G.mode = 'pinch'; G.d = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
      G.qx = (mx - b.cx - z.x) / z.s; G.qy = (my - b.cy - z.y) / z.s
    } else if (z.s > 1) { G.mode = 'pan'; G.px = t[0].clientX; G.py = t[0].clientY }
    else G.mode = null
  }

  const onTouchStart = (e: React.TouchEvent) => {
    if (anim) return
    if (e.touches.length === 1) tap.current = { ...tap.current, x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() }
    if (zoomable && (e.touches.length >= 2 || z.s > 1)) {
      // pincement (ou photo déjà zoomée) : on abandonne le balayage en cours
      if (touch.current?.dir && (dx || dy)) { setAnim(true); setDx(0); setDy(0) }
      touch.current = null
      setZ((v) => ({ ...v, anim: false }))
      startGesture(e)
      return
    }
    if (e.touches.length > 1) return
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dir: null }
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const G = g.current, ts = e.touches
    if (G.mode === 'pinch' && ts.length >= 2) {
      const mx = (ts[0].clientX + ts[1].clientX) / 2, my = (ts[0].clientY + ts[1].clientY) / 2, b = base(z)
      const s = Math.min(MAXZOOM, Math.max(0.8, G.s * Math.hypot(ts[0].clientX - ts[1].clientX, ts[0].clientY - ts[1].clientY) / G.d))
      setZ({ s, x: mx - b.cx - s * G.qx, y: my - b.cy - s * G.qy, anim: false })  // pas de borne pendant le geste
      return
    }
    if (G.mode === 'pan' && ts.length === 1) {
      setZ({ ...bound({ s: G.s, x: G.x + ts[0].clientX - G.px, y: G.y + ts[0].clientY - G.py }), anim: false })
      return
    }
    const t = touch.current
    if (!t || e.touches.length > 1) return
    const x = e.touches[0].clientX - t.x, y = e.touches[0].clientY - t.y
    if (!t.dir) { if (Math.hypot(x, y) < 10) return; t.dir = Math.abs(x) > Math.abs(y) * 1.2 ? 'h' : 'v' }
    if (t.dir === 'v') { setDy(y > 0 ? y : y * 0.25); return }  // vers le haut : simple résistance
    // au bord de la liste : résistance élastique
    const edge = (x > 0 && idx === 0) || (x < 0 && idx === list.length - 1)
    setDx(edge ? x * 0.25 : x)
  }
  // double appui : zoom ×2,5 là où on a tapé, ou retour à la taille normale
  const isDoubleTap = (e: React.TouchEvent) => {
    const T = tap.current, c = e.changedTouches?.[0]
    if (!c || e.touches.length || Date.now() - T.t > 250 || Math.hypot(c.clientX - T.x, c.clientY - T.y) > 12) return false
    const dbl = Date.now() - T.last < 320 && Math.hypot(c.clientX - T.lx, c.clientY - T.ly) < 40
    tap.current = { ...T, last: dbl ? 0 : Date.now(), lx: c.clientX, ly: c.clientY }
    return dbl
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const G = g.current
    if (zoomable && isDoubleTap(e)) {
      e.preventDefault()  // pas de clic derrière (qui fermerait)
      touch.current = null; G.mode = null
      if (z.s > 1) setZ({ ...NOZOOM, anim: true })
      else zoomAt(2.5, T0(e).x, T0(e).y, z, true)
      return
    }
    if (G.mode) {
      if (e.touches.length) { startGesture(e); return }  // un doigt levé pendant le pincement : on continue avec l'autre
      G.mode = null
      if (z.s < 1.05) setZ({ ...NOZOOM, anim: true })
      else setZ({ ...bound(z), anim: true })
      return
    }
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

  const onWheel = (e: React.WheelEvent) => {
    if (!zoomable || anim) return
    zoomAt(z.s * Math.exp(-e.deltaY / 300), e.clientX, e.clientY, z, false)
  }
  const onDoubleClick = (e: React.MouseEvent) => {
    if (!zoomable || Date.now() - tap.current.t < 1000) return  // au doigt, déjà géré par le double appui
    if (z.s > 1) setZ({ ...NOZOOM, anim: true }); else zoomAt(2.5, e.clientX, e.clientY, z, true)
  }

  const track = { transform: `translate(calc(-100% + ${dx}px), ${dy}px)`, transition: anim ? EASE : 'none' }
  // le fond s'éclaircit à mesure que la photo descend
  const fade = Math.max(0, 1 - Math.abs(dy) / (window.innerHeight * 0.6))
  return (
    <div className="lightbox" style={{ background: `rgba(0,0,0,${(0.93 * fade).toFixed(3)})` }} onClick={onClose} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd} onWheel={onWheel} onDoubleClick={onDoubleClick}>
      <div className="lb-track" style={track} onTransitionEnd={done}>
        {[idx - 1, idx, idx + 1].map((i) => <Slide key={list[i]?.path ?? `vide${i - idx}`} photo={list[i]} active={i === idx && !anim} {...(i === idx ? { zoom: z, imgRef: img } : {})} />)}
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
