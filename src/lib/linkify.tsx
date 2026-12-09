import type { ReactNode } from 'react'

// http(s)://… ou www.… ; s'arrête aux espaces et aux chevrons
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi
// ponctuation de fin de phrase collée au lien : on la laisse hors du lien
const TRAIL = /[.,;:!?'»…]+$/

function trim(url: string) {
  let u = url.replace(TRAIL, '')
  // « (voir https://x.fr) » : la parenthèse fermante n'est au lien que si elle en ouvre une
  while (u.endsWith(')') && (u.match(/\(/g)?.length ?? 0) < (u.match(/\)/g)?.length ?? 0)) u = u.slice(0, -1).replace(TRAIL, '')
  return u
}

/** Rend les URL d'un texte cliquables (nouvel onglet) ; le reste du texte est renvoyé tel quel */
export function linkify(text: string, key = 'l'): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0, i = 0
  for (const m of text.matchAll(URL_RE)) {
    const url = trim(m[0])
    if (!url.includes('.') || url.length < 5) continue
    const at = m.index!
    if (at > last) out.push(text.slice(last, at))
    const href = /^https?:\/\//i.test(url) ? url : `https://${url}`
    out.push(<a key={`${key}${i++}`} className="msg-link" href={href} target="_blank" rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}>{url}</a>)
    last = at + url.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
