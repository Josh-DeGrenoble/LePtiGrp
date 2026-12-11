import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLongPress } from './useLongPress'

/** Petit rond « ! » : rester appuyé dessus affiche l'explication (bulle), qui disparaît dès qu'on lève le doigt */
export function InfoDot({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const hide = useRef<number | undefined>(undefined)
  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    window.clearTimeout(hide.current)
    setAt({ x: Math.min(Math.max(r.left + r.width / 2, 120), window.innerWidth - 120), y: r.bottom + 6 })
  }
  const lp = useLongPress(show)
  useEffect(() => {
    if (!at) return
    const off = () => { window.clearTimeout(hide.current); hide.current = window.setTimeout(() => setAt(null), 150) }
    window.addEventListener('pointerup', off); window.addEventListener('pointercancel', off); window.addEventListener('scroll', () => setAt(null), { once: true, capture: true })
    return () => { window.removeEventListener('pointerup', off); window.removeEventListener('pointercancel', off) }
  }, [at])
  useEffect(() => () => window.clearTimeout(hide.current), [])
  return <>
    <span ref={ref} className="info-dot" aria-label={text} role="img" {...lp} onContextMenu={(e) => e.preventDefault()}>!</span>
    {at && createPortal(<span className="info-tip" role="tooltip" style={{ left: at.x, top: at.y }}>{text}</span>, document.body)}
  </>
}
