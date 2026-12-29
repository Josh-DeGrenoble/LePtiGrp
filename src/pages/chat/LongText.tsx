// Longs messages du chat : 20 lignes dans la bulle puis un fondu, et tout le texte dans une carte au centre de l'écran
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useBackClose } from '../../lib/backClose'
import { readCut, type PartRef } from '../../lib/longText'
import { Avatar } from '../../components/Avatar'
import { IconBack, IconCheck, IconClose, IconCopy, IconNext, IconReply, IconSmilePlus, IconText } from '../../components/Icons'
import { renderMentions } from './Line'

/** Lignes montrées dans la bulle ; les FADED dernières s'effacent. Raccourci seulement s'il y a au moins SPARE lignes à cacher */
const LINES = 20, FADED = 3, SPARE = 4

/** Ouvre la lecture : `read` = nombre de caractères déjà lisibles dans la bulle, `top` = depuis le bouton du haut */
export type OnRead = (read: number, top: boolean) => void

/** Texte d'un message (`children` = le même texte, mis en forme) ; `meta` = heure et coche */
export function LongText({ text, children, meta, part, onRead }: { text: string; children: ReactNode; meta: ReactNode; part?: PartRef; onRead: OnRead }) {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLSpanElement>(null)
  // trop court pour dépasser, même en très gros caractères : rien à mesurer
  const maybe = text.length > 200 || text.split('\n').length > LINES
  const [long, setLong] = useState(text.length > 900)
  useLayoutEffect(() => {
    const el = box.current
    if (!maybe || !el) { setLong(false); return }
    const measure = () => {
      const h = inner.current?.getBoundingClientRect().height, lh = parseFloat(getComputedStyle(el).lineHeight)
      if (h && lh) setLong(Math.round(h / lh) >= LINES + SPARE)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [maybe, text])

  const open = (top: boolean) => {
    const el = box.current, span = inner.current
    if (!el || !span) return
    const limit = el.getBoundingClientRect().top + (LINES - FADED) * parseFloat(getComputedStyle(el).lineHeight)
    onRead(charsAbove(span, limit), top)
  }
  const tag = part && <div className="lm-part">Partie {part.i} sur {part.n}</div>
  const next = part && part.i < part.n && <div className="lm-next">Suite dans le message suivant</div>
  if (!long) return <>{tag}<div ref={box} className="bubble-text"><span ref={inner}>{children}</span>{meta}</div>{next}</>
  return <>
    {tag}
    <button type="button" className="lm-btn" onClick={() => open(true)}><IconText size={17} /><span>Lire le message en entier</span></button>
    <div ref={box} className="bubble-text lm-cut" style={{ ['--lines' as string]: LINES, ['--faded' as string]: FADED }}><span ref={inner}>{children}</span></div>
    <button type="button" className="lm-btn" onClick={() => open(false)}><IconText size={17} /><span>Lire le message en entier</span>{meta}</button>
    {next}
  </>
}

/** Nombre de caractères de `root` affichés au-dessus de `limit` (position dans l'écran) */
function charsAbove(root: HTMLElement, limit: number) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let n = 0
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const len = node.textContent!.length
    const fits = (k: number) => { range.setStart(node!, 0); range.setEnd(node!, k); return range.getBoundingClientRect().bottom <= limit + 3 }
    if (fits(len)) { n += len; continue }
    let lo = 0, hi = len
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (fits(mid)) lo = mid; else hi = mid }
    return n + lo
  }
  return n
}

/** Tout le message, dans une carte au centre. Ce qui était lisible dans la bulle est surligné, et la lecture reprend juste après. */
export function LongReader({ text, names, read, top, part, author, avatarName, avatar, at, onPart, onReply, onReact, onClose }: {
  text: string; names: Map<string, string>; read: number; top: boolean; part?: PartRef
  author: string; avatarName: string; avatar?: string | null; at: string
  /** autre morceau d'un message séparé (absent = pas chargé) */
  onPart: { prev?: () => void; next?: () => void }
  onReply?: () => void; onReact?: () => void; onClose: () => void
}) {
  useBackClose(true, onClose)
  const body = useRef<HTMLDivElement>(null)
  const here = useRef<HTMLSpanElement>(null)
  const cut = readCut(text, read, ['tous', ...names.values()])
  useLayoutEffect(() => {
    const el = body.current
    if (!el) return
    // reprise au tiers de la carte : les dernières lignes déjà lues restent visibles au-dessus
    el.scrollTop = top || !here.current ? 0 : here.current.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - el.clientHeight * 0.3
  }, [text, cut, top])
  const [copied, setCopied] = useState(false)
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t) }, [copied])
  const d = new Date(at)
  const when = `${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
  return (
    <div className="lr-backdrop" onClick={onClose}>
      <div className="lr" role="dialog" aria-label={`Message de ${author}`} onClick={(e) => e.stopPropagation()}>
        <div className="lr-head">
          <Avatar name={avatarName} url={avatar} size={38} />
          <div className="lr-who"><b>{author}</b><small>{when}{part && ` · partie ${part.i} sur ${part.n}`}</small></div>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer"><IconClose /></button>
        </div>
        <div ref={body} className="lr-body">
          {onPart.prev && part && <button className="lm-btn" onClick={onPart.prev}><IconBack size={17} /><span>Partie {part.i - 1} sur {part.n}</span></button>}
          {cut > 0 && <span className="lr-read">{renderMentions(text.slice(0, cut), names)}</span>}
          {cut > 0 && cut < text.length && <span ref={here} className="lr-here">Suite</span>}
          {renderMentions(text.slice(cut), names)}
          {onPart.next && part && <button className="lm-btn" onClick={onPart.next}><span>Lire la partie {part.i + 1} sur {part.n}</span><IconNext size={17} /></button>}
        </div>
        <div className="lr-actions">
          {onReply && <button onClick={onReply}><IconReply size={21} />Répondre</button>}
          <button onClick={() => { navigator.clipboard?.writeText(text).then(() => setCopied(true), () => {}) }}>{copied ? <IconCheck size={21} /> : <IconCopy size={21} />}{copied ? 'Copié' : 'Copier'}</button>
          {onReact && <button onClick={onReact}><IconSmilePlus size={21} />Réagir</button>}
        </div>
      </div>
    </div>
  )
}
