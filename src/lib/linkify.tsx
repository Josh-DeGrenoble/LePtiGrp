import type { ReactNode } from 'react'

// http(s)://… ou www.… ; s'arrête aux espaces et aux chevrons
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi
// téléphones : FR (06 12 34 56 78, 06.12.34.56.78, 0612345678, +33 6 12 34 56 78, 0033…) ou international (+XX …, 8 à 15 chiffres)
const PHONE = String.raw`(?:(?:\+33|0033)[\s.-]?(?:\(0\)[\s.-]?)?|0)[1-9](?:[\s.-]?\d{2}){4}|\+(?:[1-9]\d{0,2})(?:[\s.-]?\d){6,13}`
const TOKEN_RE = new RegExp(`(${URL_RE.source})|(${PHONE})`, 'gi')
// ponctuation de fin de phrase collée au lien : on la laisse hors du lien
const TRAIL = /[.,;:!?'»…]+$/

function trim(url: string) {
  let u = url.replace(TRAIL, '')
  // « (voir https://x.fr) » : la parenthèse fermante n'est au lien que si elle en ouvre une
  while (u.endsWith(')') && (u.match(/\(/g)?.length ?? 0) < (u.match(/\)/g)?.length ?? 0)) u = u.slice(0, -1).replace(TRAIL, '')
  return u
}

/** Rend les URL (nouvel onglet) et les numéros de téléphone (tel:) d'un texte cliquables ; le reste est renvoyé tel quel.
 *  inButton : liens en <span role="link"> (un <a> ne peut pas être dans un <button>) */
export function linkify(text: string, key = 'l', inButton = false): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0, i = 0
  for (const m of text.matchAll(TOKEN_RE)) {
    const at = m.index!
    if (m[2]) {
      // pas collé à un chiffre, une lettre ou un autre numéro (montants, identifiants, dates…)
      const before = text[at - 1] ?? '', after = text[at + m[0].length] ?? ''
      if (/[\w+/,]/.test(before) || /[\w/]/.test(after) || (/[\s.,-]/.test(after) && /\d/.test(text[at + m[0].length + 1] ?? ''))) continue
      const num = m[0]
      const tel = num.replace(/\(0\)/, '').replace(/[^\d+]/g, '').replace(/^00/, '+')
      if (at > last) out.push(text.slice(last, at))
      out.push(inButton
        ? <span key={`${key}${i++}`} className="msg-link" role="link" tabIndex={0} onClick={(e) => { e.stopPropagation(); location.href = `tel:${tel}` }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); location.href = `tel:${tel}` } }}>{num}</span>
        : <a key={`${key}${i++}`} className="msg-link" href={`tel:${tel}`} onClick={(e) => e.stopPropagation()}>{num}</a>)
      last = at + num.length
      continue
    }
    const url = trim(m[0])
    if (!url.includes('.') || url.length < 5) continue
    if (at > last) out.push(text.slice(last, at))
    const href = /^https?:\/\//i.test(url) ? url : `https://${url}`
    out.push(inButton
      ? <span key={`${key}${i++}`} className="msg-link" role="link" tabIndex={0} onClick={(e) => { e.stopPropagation(); window.open(href, '_blank', 'noopener') }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); window.open(href, '_blank', 'noopener') } }}>{url}</span>
      : <a key={`${key}${i++}`} className="msg-link" href={href} target="_blank" rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}>{url}</a>)
    last = at + url.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
