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
  const cur = snaps ? list[idx] : undefined
  useEffect(() => { if (cur) markSnapsSeen([cur.id]) }, [cur?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // la suivante se prépare pendant qu'on regarde celle-ci (photos seulement : les vidéos peuvent être lourdes)
  useEffect(() => { const n = list[idx + 1]; if (snaps && n && !n.photo.v) photoUrl(n.photo).catch(() => {}) }, [idx, list, snaps])
  if (!snaps || !cur) return null

  const go = (d: number) => { const n = idx + d; if (n < 0) return; if (n >= list.length) onClose(); else setIdx(n) }
  const end = (e: React.PointerEvent) => {
    const t = touch.current; touch.current = null
    if (!t) return
    if (dy > window.innerHeight * 0.15) { setDy(0); onClose(); return }
    setDy(0)
    if (t.moved || (e.target as HTMLElement).closest('button')) return
    go(e.clientX < window.innerWidth * 0.3 ? -1 : 1)
  }
  return (
    <div className="snap-viewer" style={{ transform: dy ? `translateY(${dy}px)` : undefined, opacity: dy ? Math.max(0.3, 1 - dy / 600) : undefined }}
      onPointerDown={(e) => { touch.current = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false } }}
      onPointerMove={(e) => {
        const t = touch.current
        if (!t) return
        const y = e.clientY - t.y
        if (Math.abs(y) > 10 || Math.abs(e.clientX - t.x) > 10) t.moved = true
        if (y > 0 && Math.abs(y) > Math.abs(e.clientX - t.x)) setDy(y)
      }}
      onPointerUp={end} onPointerCancel={() => { touch.current = null; setDy(0) }}>
      <div className="snap-bars">{list.map((s, i) => <span key={s.id} className={i < idx ? 'done' : i === idx ? 'on' : ''} />)}</div>
      <div className="snap-head">
        <b>{cur.who}</b><span>{hhmm(new Date(cur.at))}</span>
        <button className="pe-btn" onClick={onClose} aria-label="Fermer"><IconClose size={22} /></button>
      </div>
      <SnapMedia key={cur.id} photo={cur.photo} onEnded={() => go(1)} />
      {cur.text && <div className="snap-caption">{cur.text}</div>}
      <div className="snap-hint">{idx + 1} / {list.length}</div>
    </div>
  )
}

function SnapMedia({ photo, onEnded }: { photo: PhotoRef; onEnded: () => void }) {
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
    <img src={url ?? photo.th} className={url ? '' : 'blur'} alt="" draggable={false} />
    {failed && <span className="photo-failed">{navigator.onLine ? '🔒 Photo indisponible' : 'Hors ligne'}</span>}
  </div>
}
