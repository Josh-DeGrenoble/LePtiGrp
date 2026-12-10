import { useRef, useState } from 'react'

/** Image zoomable à deux doigts (le zoom natif de la page est bloqué), double appui = zoom / retour */
export function ZoomImage({ src, alt }: { src: string; alt: string }) {
  const [v, setV] = useState({ s: 1, x: 0, y: 0 })
  const g = useRef<{ s: number; x: number; y: number; d: number; qx: number; qy: number; px: number; py: number; lastTap: number }>(
    { s: 1, x: 0, y: 0, d: 0, qx: 0, qy: 0, px: 0, py: 0, lastTap: 0 })
  const box = useRef<HTMLDivElement>(null)
  const center = () => { const r = box.current!.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 } }
  const clamp = (s: number) => Math.min(5, Math.max(1, s))
  const start = (e: React.TouchEvent, cur = v) => {
    const t = e.touches, G = g.current
    Object.assign(G, cur)
    if (t.length >= 2) {
      const mx = (t[0].clientX + t[1].clientX) / 2, my = (t[0].clientY + t[1].clientY) / 2, { cx, cy } = center()
      G.d = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
      // point de l'image sous le milieu des doigts : il doit y rester
      G.qx = (mx - cx - cur.x) / cur.s; G.qy = (my - cy - cur.y) / cur.s
    } else { G.d = 0; G.px = t[0].clientX; G.py = t[0].clientY }
  }
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      const now = Date.now(), G = g.current
      if (now - G.lastTap < 300) { G.lastTap = 0; setV(v.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 }); return }
      G.lastTap = now
    }
    start(e)
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const t = e.touches, G = g.current
    if (t.length >= 2 && G.d) {
      const mx = (t[0].clientX + t[1].clientX) / 2, my = (t[0].clientY + t[1].clientY) / 2, { cx, cy } = center()
      const s = clamp(G.s * Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) / G.d)
      setV(s === 1 ? { s, x: 0, y: 0 } : { s, x: mx - cx - s * G.qx, y: my - cy - s * G.qy })
    } else if (t.length === 1 && !G.d && G.s > 1) {
      setV({ s: G.s, x: G.x + t[0].clientX - G.px, y: G.y + t[0].clientY - G.py })
    }
  }
  // un doigt levé pendant un pincement : on repart de l'état actuel avec le doigt restant
  const onTouchEnd = (e: React.TouchEvent) => { if (e.touches.length) start(e, v) }
  return (
    <div className="file-viewer-body" ref={box} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
      <img src={src} alt={alt} style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})`, transformOrigin: 'center' }} draggable={false} />
    </div>
  )
}
