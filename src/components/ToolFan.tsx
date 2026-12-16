import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconClose, IconToolbox } from './Icons'
import { ToolIcon } from './ToolIcon'
import { useBackClose } from '../lib/backClose'
import { TOOLS, type ToolKind } from '../lib/tools'

const KINDS: ToolKind[] = ['notes', 'accounts', 'polls', 'calendar', 'santa']
const R = 125 // rayon de l'arc (px)
const FROM = 30, TO = -60 // degrés : 0 = au-dessus, 30 = en haut à gauche (reste dans l'écran), -60 = en haut à droite (sans toucher le +)

/**
 * Bouton rond de l'accueil, entre le bord gauche et le + (ligne outils, +, photo) : déploie en arc de cercle un petit bouton par outil. Toucher à côté (ou retour) les fait rentrer.
 */
export function ToolFan() {
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  useBackClose(open, () => setOpen(false))
  const items: { key: string; label: string; icon: React.ReactNode; to: string }[] = [
    ...KINDS.map((k) => ({ key: k, label: TOOLS[k].label, icon: <ToolIcon kind={k} size={22} />, to: `/${k}` })),
  ]
  const go = (to: string) => { setOpen(false); nav(to, { state: { from: '/', root: '/' } }) }
  return <>
    {open && <div className="fan-backdrop" onClick={() => setOpen(false)} />}
    <div className={`fan${open ? ' open' : ''}`}>
      {items.map((it, i) => {
        const a = ((FROM + (TO - FROM) * i / (items.length - 1)) * Math.PI) / 180
        const x = -Math.sin(a) * R, y = -Math.cos(a) * R
        return <button key={it.key} className="fan-item" aria-label={it.label} title={it.label} tabIndex={open ? 0 : -1}
          style={{ '--x': `${x.toFixed(1)}px`, '--y': `${y.toFixed(1)}px`, '--d': `${(open ? i : items.length - 1 - i) * 28}ms` } as React.CSSProperties}
          onClick={() => go(it.to)}>{it.icon}</button>
      })}
      <button className="fan-main" onClick={() => setOpen((o) => !o)} aria-label="Outils" aria-expanded={open}>{open ? <IconClose size={26} /> : <IconToolbox size={28} />}</button>
    </div>
  </>
}
