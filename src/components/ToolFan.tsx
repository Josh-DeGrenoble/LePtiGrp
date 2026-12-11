import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconClose, IconToolbox, IconDashboard } from './Icons'
import { ToolIcon } from './ToolIcon'
import { useBackClose } from '../lib/backClose'
import { TOOLS, type ToolKind } from '../lib/tools'

const KINDS: ToolKind[] = ['notes', 'accounts', 'polls', 'calendar', 'santa']
const R = 118 // rayon de l'arc (px)
const FROM = 0, TO = 128 // degrés : 0 = au-dessus, 90 = à gauche (s'arrête avant le + du dessous)

/**
 * Bouton rond de l'accueil, au-dessus du + : déploie en arc de cercle un petit bouton par outil
 * et un pour le tableau de bord. Toucher à côté (ou retour) les fait rentrer.
 */
export function ToolFan() {
  const nav = useNavigate()
  const [open, setOpen] = useState(false)
  useBackClose(open, () => setOpen(false))
  const items: { key: string; label: string; icon: React.ReactNode; to: string }[] = [
    { key: 'dash', label: 'Tableau de bord', icon: <IconDashboard size={22} />, to: '/tableau' },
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
