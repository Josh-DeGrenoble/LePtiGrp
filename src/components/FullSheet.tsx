import { useEffect, useRef, type ReactNode } from 'react'
import { useBackClose } from '../lib/backClose'
import { IconClose } from './Icons'

/**
 * Fenêtre de saisie qui prend tout l'écran : croix en haut, bouton principal toujours visible en bas (au-dessus du clavier).
 * Ne se ferme que par la croix ou le retour du téléphone, jamais en balayant ou en touchant à côté.
 */
export function FullSheet({ open, onClose, title, action, autoFocus, head, children }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; autoFocus?: boolean
  /** remplace le titre dans l'en-tête (le titre reste lu par les lecteurs d'écran) */
  head?: ReactNode
  action: { label: string; onClick: () => void; disabled?: boolean }
}) {
  const box = useRef<HTMLDivElement>(null)
  useBackClose(open, onClose)
  useEffect(() => {
    if (open && autoFocus) box.current?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true })
  }, [open, autoFocus])
  if (!open) return null
  return (
    <div className="full-sheet" role="dialog" aria-label={title}>
      <header className="topbar">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer"><IconClose /></button>
        {head ?? <h1>{title}</h1>}
        <span className="full-sheet-side" />
      </header>
      <div className="full-sheet-body" ref={box}>{children}</div>
      <div className="footer-bar"><button type="button" className="btn primary full-sheet-ok" disabled={action.disabled} onClick={action.onClick}>{action.label}</button></div>
    </div>
  )
}
