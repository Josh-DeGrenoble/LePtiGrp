import { useRef } from 'react'

/**
 * Glisser horizontalement (calendriers) : à gauche = suivant, à droite = précédent.
 * Renvoie les gestionnaires à poser sur la zone ; un geste surtout vertical est ignoré (défilement, fermeture de pop-up).
 */
export function useSwipeX(onPrev: () => void, onNext: () => void, { canPrev = true, canNext = true } = {}) {
  const t = useRef<{ x: number; y: number } | null>(null)
  return {
    onTouchStart: (e: React.TouchEvent) => { t.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } },
    onTouchEnd: (e: React.TouchEvent) => {
      const s = t.current; t.current = null
      if (!s) return
      const dx = e.changedTouches[0].clientX - s.x, dy = e.changedTouches[0].clientY - s.y
      if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.5) return
      if (dx < 0 && canNext) onNext()
      if (dx > 0 && canPrev) onPrev()
    },
  }
}
