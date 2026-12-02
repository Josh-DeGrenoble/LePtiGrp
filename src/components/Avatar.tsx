import { useEffect, useState } from 'react'

const COLORS = ['#f59e0b', '#10b981', '#2563eb', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6', '#f97316']

function hash(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** `group` : conversation à plus de 2 personnes, avatar en carré arrondi (rond sinon) */
export function Avatar({ name, url, size = 44, group }: { name: string; url?: string | null; size?: number; group?: boolean }) {
  const borderRadius = group ? size * 0.3 : '50%'
  // Avatar prédéfini : "emoji:🦊:#f59e0b"
  if (url?.startsWith('emoji:')) {
    const [, emoji, bg] = url.split(':')
    return <div className="avatar" style={{ width: size, height: size, background: bg, fontSize: size * 0.55, borderRadius }}>{emoji}</div>
  }
  return <Photo key={url ?? ''} name={name} url={url} size={size} borderRadius={borderRadius} />
}

/** Photo, ou initiales sur fond coloré tant qu'elle charge et si elle ne charge pas (hors ligne, supprimée…) */
function Photo({ name, url, size, borderRadius }: { name: string; url?: string | null; size: number; borderRadius: number | string }) {
  const [failed, setFailed] = useState(false)
  // Retour du réseau : on retente la photo
  useEffect(() => {
    if (!failed) return
    const retry = () => setFailed(false)
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [failed])
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'
  const box = { width: size, height: size, background: COLORS[hash(name) % COLORS.length], fontSize: size * 0.4, borderRadius }
  if (url && !failed) return (
    <div className="avatar avatar-img" style={box}>
      <span aria-hidden>{initials}</span>
      <img src={url} alt="" draggable={false} onError={() => setFailed(true)} />
    </div>
  )
  return <div className="avatar" style={box}>{initials}</div>
}

/** Couleur attribuée à un nom (avatar sans photo, nom dans les bulles de groupe) */
export const colorOf = (name: string) => COLORS[hash(name) % COLORS.length]
