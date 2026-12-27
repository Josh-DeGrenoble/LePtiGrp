import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useBackClose } from '../lib/backClose'
import { IconClose } from './Icons'

const TYPABLE = 'input:not([type=date]):not([type=time]):not([type=datetime-local]):not([type=range]):not([type=checkbox]):not([type=radio]):not([disabled]), textarea'

/**
 * Pop-up qui monte du bas de l'écran ; se ferme en touchant à côté ou en balayant vers le bas.
 * `form` : pop-up de saisie, accrochée en HAUT de l'écran : le clavier s'ouvre en bas sans rien faire bouger
 * (les champs restent à leur place, clavier ouvert ou fermé). `autoFocus` : clavier ouvert sur le 1er champ.
 * Une pop-up de saisie ne se ferme pas par accident : croix, poignée du bas ou retour du téléphone ; toucher à côté
 * pendant la saisie range seulement le clavier. (Sur iPhone le clavier recouvre la page sans la rétrécir : la pop-up
 * n'a alors rien à défiler, et faire glisser le contenu vers le haut la fermait.)
 */
export function Sheet({ open, onClose, title, children, tall, form, autoFocus, top }: {
  open: boolean; onClose: () => void; title?: string; children: ReactNode; tall?: boolean; form?: boolean; autoFocus?: boolean
  /** se déplie depuis le HAUT (filtres, partages / QR) ; toujours le cas pour `form` */
  top?: boolean
}) {
  const fromTop = !!(form || top)
  const [dy, setDy] = useState(0)
  useBackClose(open, onClose)
  const start = useRef<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const typing = useRef(false)
  // le doigt qui a ouvert la fenêtre (appui long) se relève dessus : on ignore les touches des 350 premières ms
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!open) { setReady(false); return }
    const t = setTimeout(() => setReady(true), 350)
    return () => clearTimeout(t)
  }, [open])
  useEffect(() => {
    if (open && autoFocus) box.current?.querySelector<HTMLElement>(TYPABLE)?.focus({ preventScroll: true })
  }, [open, autoFocus])
  if (!open) return null
  // en haut : on balaie vers le haut pour fermer
  const dir = fromTop ? -1 : 1

  const onTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    // pas de balayage si le contenu est défilé ou si on manipule un élément qui gère son propre glisser
    const noSwipe = (e.target as HTMLElement).closest('[data-no-swipe], input[type=range]')
    // bas : fermer en tirant vers le bas seulement si le contenu est tout en haut ;
    // haut : fermer en poussant vers le haut quand le contenu est tout en bas (ou depuis la poignée du bas)
    const el = e.currentTarget
    const atEdge = form ? !!(e.target as HTMLElement).closest('.sheet-handle')
      : fromTop
      ? el.scrollTop + el.clientHeight >= el.scrollHeight - 2 || !!(e.target as HTMLElement).closest('.sheet-handle')
      : el.scrollTop <= 0
    start.current = atEdge && !noSwipe ? e.touches[0].clientY : null
  }
  const onTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (start.current === null) return
    const d = dir * (e.touches[0].clientY - start.current)
    // geste dans l'autre sens (on défile le contenu) : ce n'est pas une fermeture
    if (d < 0 && !dy) { start.current = null; return }
    setDy(Math.max(0, d))
  }
  const onTouchEnd = () => {
    if (dy > 90) onClose()
    setDy(0); start.current = null
  }

  // le champ perd le focus dès l'appui, avant le clic : on note ici si on était en train d'écrire
  const onDown = () => { typing.current = !!form && !!box.current?.contains(document.activeElement) && !!document.activeElement?.matches(TYPABLE) }
  const onOutside = () => {
    if (typing.current) { typing.current = false; (document.activeElement as HTMLElement | null)?.blur(); return }
    onClose()
  }

  return (
    <div className={`sheet-backdrop${fromTop ? ' top' : ''}`} onPointerDown={onDown} onClick={onOutside} style={ready ? undefined : { pointerEvents: 'none' }}>
      <div ref={box} className={`sheet${tall ? ' tall' : ''}${form ? ' form' : ''}${fromTop ? ' from-top' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog"
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}
        style={dy ? { transform: `translateY(${dir * dy}px)`, transition: 'none' } : undefined}>
        {!fromTop && <div className="sheet-handle" />}
        {form && <button type="button" className="icon-btn sheet-close" onClick={onClose} aria-label="Fermer"><IconClose /></button>}
        {title && <div className="sheet-title">{title}</div>}
        {children}
        {fromTop && <div className="sheet-handle bottom" />}
      </div>
    </div>
  )
}

/** Bouton principal collé en bas de la pop-up, toujours visible même quand le contenu défile */
export function SheetAction({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return <div className="sheet-action"><button className="btn primary wide" disabled={disabled} onClick={onClick}>{children}</button></div>
}

export function SheetButton({ children, onClick, danger, disabled, icon }: { children: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean; icon?: ReactNode }) {
  return <button className={`sheet-btn${danger ? ' danger' : ''}${icon ? ' with-icon' : ''}`} onClick={onClick} disabled={disabled}>{icon}{children}</button>
}

export function Toggle({ label, checked, onChange, disabled }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`toggle-row${disabled ? ' disabled' : ''}`}>
      <span>{label}</span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="toggle" />
    </label>
  )
}
