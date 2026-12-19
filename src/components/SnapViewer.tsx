import { useEffect, useRef, useState } from 'react'
import { photoUrl, cachedPhoto, type PhotoRef } from '../lib/media'
import { markSnapsSeen } from '../lib/snaps'
import { useBackClose } from '../lib/backClose'
import { hhmm } from '../lib/format'
import { IconClose } from './Icons'

export type Snap = { id: number; photo: PhotoRef; who: string; at: string; text?: string }

/**
 * Photos / vidéos pas encore vues, en plein écran et à la suite (façon Snap / stories) :
 * toucher à droite = suivante, à gauche = précédente, balayer vers le bas = fermer. Après la dernière, on ferme.
 * Pincer à deux doigts = zoomer (photos) ; zoomée, glisser déplace la photo et toucher revient à la taille normale.
 * Chaque photo affichée est marquée vue : elle apparaît ensuite dans le chat.
 * La liste est figée à l'ouverture (elle ne rétrécit pas pendant qu'on regarde).
 */
export function SnapViewer({ snaps, onClose }: { snaps: Snap[] | null; onClose: () => void }) {
  const [list, setList] = useState<Snap[]>([])
  const [idx, setIdx] = useState(0)
  const [dy, setDy] = useState(0)
  const touch = useRef<{ x: number; y: number; t: number; moved: boolean } | null>(null)
  useBackClose(!!snaps, onClose)
  useEffect(() => { if (snaps) { setList(snaps); setIdx(0); setDy(0) } }, [snaps])
  // zoom (le zoom natif est bloqué dans l'appli)
  const [z, setZ] = useState<Zoom & { anim: boolean }>({ ...NOZOOM, anim: false })
  const img = useRef<HTMLImageElement>(null)
  const pts = useRef(new Map<number, { x: number; y: number }>())
  const g = useRef<{ mode: 'pinch' | 'pan' | null; d: number; qx: number; qy: number; px: number; py: number; used: boolean } & Zoom>({ mode: null, d: 0, qx: 0, qy: 0, px: 0, py: 0, used: false, ...NOZOOM })
  useEffect(() => { setZ({ ...NOZOOM, anim: false }); g.current.mode = null }, [idx, snaps])
  const cur = snaps ? list[idx] : undefined
  useEffect(() => { if (cur) markSnapsSeen([cur.id]) }, [cur?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // la suivante se prépare pendant qu'on regarde celle-ci (photos seulement : les vidéos peuvent être lourdes)
  useEffect(() => { const n = list[idx + 1]; if (snaps && n && !n.photo.v) photoUrl(n.photo).catch(() => {}) }, [idx, list, snaps])
  if (!snaps || !cur) return null

  const zoomable = !cur.photo.v
  // centre de la photo sans déplacement et sa taille à l'échelle 1
  const base = (c: Zoom) => {
    const r = img.current?.getBoundingClientRect()
    if (!r) return { cx: window.innerWidth / 2, cy: window.innerHeight / 2, bw: window.innerWidth, bh: window.innerHeight }
    return { cx: r.left + r.width / 2 - c.x, cy: r.top + r.height / 2 - c.y, bw: r.width / c.s, bh: r.height / c.s }
  }
  const bound = (v: Zoom): Zoom => {
    if (v.s <= 1.05) return NOZOOM
    const b = base(z), mx = Math.max(0, (b.bw * v.s - window.innerWidth) / 2), my = Math.max(0, (b.bh * v.s - window.innerHeight) / 2)
    return { s: v.s, x: Math.min(mx, Math.max(-mx, v.x)), y: Math.min(my, Math.max(-my, v.y)) }
  }
  const startGesture = () => {
    const p = [...pts.current.values()], G = g.current
    Object.assign(G, { s: z.s, x: z.x, y: z.y })
    if (p.length >= 2) {
      const b = base(z), mx = (p[0].x + p[1].x) / 2, my = (p[0].y + p[1].y) / 2
      G.mode = 'pinch'; G.used = true; G.d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1
      G.qx = (mx - b.cx - z.x) / z.s; G.qy = (my - b.cy - z.y) / z.s
    } else if (p.length === 1 && z.s > 1) { G.mode = 'pan'; G.px = p[0].x; G.py = p[0].y }
    else G.mode = null
  }

  const go = (d: number) => { const n = idx + d; if (n < 0) return; if (n >= list.length) onClose(); else setIdx(n) }
  const end = (e: React.PointerEvent) => {
    pts.current.delete(e.pointerId)
    const G = g.current
    if (G.mode || G.used) {
      if (pts.current.size) { startGesture(); return }  // un doigt levé : on continue avec l'autre
      const t = touch.current; touch.current = null
      const tapped = G.mode === 'pan' && !t?.moved && !(e.target as HTMLElement).closest('button')
      G.mode = null; G.used = false
      setZ({ ...(tapped ? NOZOOM : bound(z)), anim: true })  // zoomée : toucher = retour à la taille normale
      return
    }
    const t = touch.current; touch.current = null
    if (!t) return
    if (dy > window.innerHeight * 0.15) { setDy(0); onClose(); return }
    setDy(0)
    if (t.moved || (e.target as HTMLElement).closest('button')) return
    go(e.clientX < window.innerWidth * 0.3 ? -1 : 1)
  }
  return (
    <div className="snap-viewer" style={{ transform: dy ? `translateY(${dy}px)` : undefined, opacity: dy ? Math.max(0.3, 1 - dy / 600) : undefined }}
      onPointerDown={(e) => {
        pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        if (pts.current.size === 1) touch.current = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false }
        if (zoomable && (pts.current.size >= 2 || z.s > 1)) { setDy(0); setZ((v) => ({ ...v, anim: false })); startGesture() }
      }}
      onPointerMove={(e) => {
        if (pts.current.has(e.pointerId)) pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
        const G = g.current, p = [...pts.current.values()], t = touch.current
        if (t && (Math.abs(e.clientY - t.y) > 10 || Math.abs(e.clientX - t.x) > 10)) t.moved = true
        if (G.mode === 'pinch' && p.length >= 2) {
          const b = base(z), mx = (p[0].x + p[1].x) / 2, my = (p[0].y + p[1].y) / 2
          const s = Math.min(MAXZOOM, Math.max(0.8, G.s * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / G.d))
          setZ({ s, x: mx - b.cx - s * G.qx, y: my - b.cy - s * G.qy, anim: false })
          return
        }
        if (G.mode === 'pan' && p.length === 1) { setZ({ ...bound({ s: G.s, x: G.x + p[0].x - G.px, y: G.y + p[0].y - G.py }), anim: false }); return }
        if (G.mode || G.used || !t) return
        const y = e.clientY - t.y
        if (Math.abs(y) > 10 || Math.abs(e.clientX - t.x) > 10) t.moved = true
        if (y > 0 && Math.abs(y) > Math.abs(e.clientX - t.x)) setDy(y)
      }}
      onPointerUp={end} onPointerCancel={(e) => { pts.current.delete(e.pointerId); if (!pts.current.size) { g.current.mode = null; g.current.used = false; setZ((v) => ({ ...bound(v), anim: true })) }; touch.current = null; setDy(0) }}>
      <div className="snap-bars">{list.map((s, i) => <span key={s.id} className={i < idx ? 'done' : i === idx ? 'on' : ''} />)}</div>
      <div className="snap-head">
        <b>{cur.who}</b><span>{hhmm(new Date(cur.at))}</span>
        <button className="pe-btn" onClick={onClose} aria-label="Fermer"><IconClose size={22} /></button>
      </div>
      <SnapMedia key={cur.id} photo={cur.photo} onEnded={() => go(1)} zoom={z} imgRef={img} />
      {cur.text && <div className="snap-caption">{cur.text}</div>}
      <div className="snap-hint">{idx + 1} / {list.length}</div>
    </div>
  )
}

type Zoom = { s: number; x: number; y: number }
const NOZOOM: Zoom = { s: 1, x: 0, y: 0 }
const MAXZOOM = 5

function SnapMedia({ photo, onEnded, zoom, imgRef }: { photo: PhotoRef; onEnded: () => void; zoom: Zoom & { anim: boolean }; imgRef: React.RefObject<HTMLImageElement | null> }) {
  const [url, setUrl] = useState<string | null>(() => cachedPhoto(photo) ?? null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    photoUrl(photo).then((u) => { if (alive) { if (u) setUrl(u); else setFailed(true) } }).catch(() => alive && setFailed(true))
    return () => { alive = false }
  }, [photo])
  if (photo.v) return <div className="snap-media">
    {url ? <video src={url} poster={photo.po} autoPlay playsInline onEnded={onEnded} />
      : <><img src={photo.po ?? photo.th} alt="" draggable={false} />{!failed && <span className="spinner" aria-label="Chargement de la vidéo" />}</>}
    {failed && <span className="photo-failed">{navigator.onLine ? '🔒 Vidéo indisponible' : 'Hors ligne'}</span>}
  </div>
  return <div className="snap-media">
    <img ref={imgRef} src={url ?? photo.th} className={url ? '' : 'blur'} alt="" draggable={false}
      style={zoom.s !== 1 || zoom.anim ? { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.s})`, transition: zoom.anim ? 'transform .25s ease-out' : 'none' } : undefined} />
    {failed && <span className="photo-failed">{navigator.onLine ? '🔒 Photo indisponible' : 'Hors ligne'}</span>}
  </div>
}
