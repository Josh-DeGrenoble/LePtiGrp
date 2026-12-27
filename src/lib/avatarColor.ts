/** Couleur et initiales d'un avatar sans photo (sans React : aussi utilisé par le service worker pour l'image des notifs) */
const COLORS = ['#f59e0b', '#10b981', '#2563eb', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6', '#f97316']

function hash(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

/** Couleur attribuée à un nom (avatar sans photo, nom dans les bulles de groupe) */
export const colorOf = (name: string) => COLORS[hash(name) % COLORS.length]
export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?'
