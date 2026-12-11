import { useId } from 'react'
import type { DayWeather } from '../lib/weather'

// Dessins en viewBox 40 × 40 (style « Doux » : dégradés, ombre douce, soleil uni)
const cloudPath = (x: number, y: number, s: number) => {
  const t = (a: number, b: number) => `${x + a * s} ${y + b * s}`
  return `M${t(-10, 6)} C ${t(-15, 6)}, ${t(-15, -2)}, ${t(-9, -2)} C ${t(-8, -9)}, ${t(2, -11)}, ${t(4, -4)} C ${t(9, -7)}, ${t(15, -3)}, ${t(12, 2)} C ${t(15, 3)}, ${t(15, 6)}, ${t(11, 6)} Z`
}
const dropPath = (x: number, y: number, s = 1) =>
  `M${x} ${y - 4 * s} C ${x + 3 * s} ${y}, ${x + 2.6 * s} ${y + 3 * s}, ${x} ${y + 3 * s} C ${x - 2.6 * s} ${y + 3 * s}, ${x - 3 * s} ${y}, ${x} ${y - 4 * s} Z`
// flocon : 3 traits croisés (6 branches)
const flakePath = (x: number, y: number, r: number) => [0, 60, 120].map((deg) => {
  const a = (deg * Math.PI) / 180, c = Math.cos(a) * r, s = Math.sin(a) * r
  return `M${(x - c).toFixed(2)} ${(y - s).toFixed(2)} L${(x + c).toFixed(2)} ${(y + s).toFixed(2)}`
}).join(' ')
const boltPath = (x: number, y: number) => `M${x + 1.5} ${y - 6} L${x - 3.5} ${y + 1} L${x} ${y + 1} L${x - 2} ${y + 7} L${x + 4} ${y - 1} L${x + 0.5} ${y - 1} Z`
// gouttes en quinconce [x, y, taille] : 2 en diagonale, 3 en triangle ; à droite de l'éclair en cas d'orage
const DROPS: Record<'storm' | 'rain', Record<number, [number, number, number][]>> = {
  rain: { 1: [[20, 31, 1]], 2: [[16.5, 29, 0.9], [23, 33.5, 1]], 3: [[14.5, 29, 0.85], [25.5, 29.5, 0.85], [20, 34.5, 1]] },
  storm: { 1: [[25, 31, 1]], 2: [[23.5, 29, 0.9], [28.5, 33.5, 1]], 3: [[22.5, 29, 0.85], [30, 29.5, 0.85], [26.3, 34.5, 1]] },
}

export function WeatherIcon({ w, size = 36 }: { w: DayWeather; size?: number }) {
  const id = useId().replace(/:/g, '')
  const u = (k: string) => `url(#${k}${id})`
  const up = w.drops ? -3 : 0
  const sun = (x: number, y: number, r: number, sw: number) => (
    <g filter={u('f')}>
      {Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4, c = Math.cos(a), s = Math.sin(a)
        return <line key={i} x1={x + c * (r + 2.4)} y1={y + s * (r + 2.4)} x2={x + c * (r + 5.6)} y2={y + s * (r + 5.6)} stroke="#fbbf24" strokeWidth={sw} strokeLinecap="round" />
      })}
      <circle cx={x} cy={y} r={r} fill={u('s')} />
    </g>
  )
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} overflow="visible" aria-hidden>
      <defs>
        <radialGradient id={`s${id}`} cx=".4" cy=".35" r=".7"><stop offset="0" stopColor="#fde68a" /><stop offset=".6" stopColor="#fbbf24" /><stop offset="1" stopColor="#f59e0b" /></radialGradient>
        <linearGradient id={`c${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#cfd8e3" /></linearGradient>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c3cad5" /><stop offset="1" stopColor="#7c8797" /></linearGradient>
        {/* nuage de pluie : gris moyen à 2 gouttes, gris foncé à 3 (sans éclair) */}
        <linearGradient id={`m${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#a3acb9" /><stop offset="1" stopColor="#5f6b7c" /></linearGradient>
        <linearGradient id={`n${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8892a0" /><stop offset="1" stopColor="#3f4a5a" /></linearGradient>
        <linearGradient id={`k${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#64748b" /><stop offset="1" stopColor="#1e293b" /></linearGradient>
        <linearGradient id={`d${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7dd3fc" /><stop offset="1" stopColor="#2563eb" /></linearGradient>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fef08a" /><stop offset="1" stopColor="#f59e0b" /></linearGradient>
        <filter id={`f${id}`} x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="1.2" stdDeviation="1.2" floodColor="#0f172a" floodOpacity=".25" /></filter>
      </defs>
      {w.kind === 'sun' && sun(20, 20, 6.5, 2.2)}
      {w.kind === 'part' && <>{sun(14, 13 + up * 0.5, 4.3, 1.8)}<path d={cloudPath(22, 22 + up, 1)} fill={u('c')} filter={u('f')} /></>}
      {w.kind === 'cloud' && <path d={cloudPath(20, 20 + up, 1.2)} fill={u(w.drops >= 3 ? 'n' : w.drops === 2 ? 'm' : 'g')} filter={u('f')} />}
      {w.kind === 'storm' && <>
        <path d={cloudPath(20, 17 + up * 0.4, 1.2)} fill={u('k')} filter={u('f')} />
        <path d={boltPath(w.drops ? 14 : 20, 29 + up * 0.3)} fill={u('b')} filter={u('f')} />
      </>}
      {/* pluie et neige : au moins 2 éléments, en alternant goutte / flocon */}
      {(DROPS[w.kind === 'storm' ? 'storm' : 'rain'][w.mix ? Math.max(2, w.drops) : w.drops] ?? []).map(([x, y, k0], i) => { const k = w.mix && w.drops === 1 ? k0 * 0.75 : k0; return w.snow || (w.mix && i % 2 === 1)
        ? <path key={i} d={flakePath(x, y - 0.5, 3.6 * k)} stroke="#7cc4fa" strokeWidth={1.5} strokeLinecap="round" fill="none" />
        : <g key={i}>
        <path d={dropPath(x, y, k)} fill={u('d')} />
        <ellipse cx={x - 0.9 * k} cy={y + 0.3} rx=".6" ry="1.1" fill="#fff" opacity=".7" />
      </g> })}
    </svg>
  )
}
