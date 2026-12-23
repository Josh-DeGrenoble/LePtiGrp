// Morceau du chat (src/pages/Chat.tsx), sorti pour garder des fichiers lisibles
import { useRef, useState, type ReactNode } from 'react'
import { type Message } from '../../lib/supabase'
import { type Pending } from '../../lib/network'
import { IconPin, IconReply } from '../../components/Icons'
import { swallowNextClick } from '../../components/useLongPress'
import { Photo } from '../../components/Photo'
import { type Plain } from '../../lib/e2ee'
import { fileLabel } from '../../lib/format'
import { pollEmojiOf, withPollEmoji } from '../../lib/polls'
import { renderMentions } from './Line'

export function keepBig(old: Message, upd: Message): Message {
  const m = { ...old, ...upd }
  // message supprimé : on ne remet surtout pas l'ancien contenu
  if (upd.deleted_at) return { ...m, content: null, ciphertext: null, has_media: false, poll_id: null }
  for (const k of ['ciphertext', 'content', 'epoch', 'client_id'] as const) if (upd[k] == null && old[k] != null) (m as Record<string, unknown>)[k] = old[k]
  return m
}

/** Aperçu du message dans le menu d'appui long (texte limité à quelques lignes, photo en petit) */
export function MenuPreview({ m, plain, names }: { m: Message; plain: Plain | undefined; names: Map<string, string> }) {
  if (!plain) return <i className="muted">🔒 Déchiffrement…</i>
  if (plain.status === 'locked' || plain.status === 'invalid') return <i className="muted">{plain.status === 'locked' ? '🔒 Message illisible' : '⚠️ Message altéré'}</i>
  return <>
    {plain.photo && <div className="mm-photo"><Photo photo={plain.photo} square /></div>}
    {plain.file && <div className="mm-file">{fileLabel(plain.file)}</div>}
    {m.poll_id && !plain.text && <div>{pollEmojiOf(m.poll_id)} Sondage</div>}
    {plain.text && <div className="mm-text">{renderMentions(m.poll_id ? withPollEmoji(plain.text, pollEmojiOf(m.poll_id)) : plain.text, names)}</div>}
  </>
}

/** Enveloppe qui replie / déplie son contenu en fondu (filtre des messages épinglés) ; `line` : une ligne dans une bulle */
export function Fold({ hidden, line, children, dataKey, mid, arrive }: { hidden: boolean; line?: boolean; children: React.ReactNode; dataKey?: string; mid?: number; arrive?: boolean }) {
  return <div className={`fold${hidden ? ' out' : ''}${line ? ' line' : ''}${arrive ? ' arrive' : ''}`} aria-hidden={hidden} data-key={dataKey} data-mid={mid}><div className="fold-in">{children}</div></div>
}

/** Glisser une bulle vers la droite pour y répondre, vers la gauche pour l'épingler (ou la désépingler).
 *  Le défilement vertical, le toucher (smileys) et l'appui long (menu) restent gérés ailleurs :
 *  le glisser ne démarre qu'après 12 px nettement horizontaux. Sans callback, le sens est désactivé. */
export function SwipeRow({ onRight, onLeft, leftPinned, children }: {
  onRight?: (target: HTMLElement) => void; onLeft?: (target: HTMLElement) => void
  leftPinned?: (target: HTMLElement) => boolean; children: ReactNode
}) {
  const [dx, setDx] = useState(0)
  const [pinnedNow, setPinnedNow] = useState(false)
  const st = useRef<{ x: number; y: number; on: boolean; t: HTMLElement; dx: number; id: number } | null>(null)
  const TRIGGER = 56
  const end = (ok: boolean) => {
    const s = st.current; st.current = null
    if (!s?.on) return
    swallowNextClick()  // pas de clic (photo, lien) au relâchement
    if (ok && s.dx >= TRIGGER) onRight?.(s.t)
    else if (ok && s.dx <= -TRIGGER) onLeft?.(s.t)
    setDx(0)
  }
  const p = Math.min(1, Math.abs(dx) / TRIGGER)
  // au-delà du seuil, la bulle résiste (comme un élastique)
  const elastic = (d: number) => d < TRIGGER ? d : TRIGGER + (d - TRIGGER) * 0.25
  return (
    <div className={`swipe-row${dx ? ' dragging' : ''}`}
      onPointerDown={(e) => {
        if ((!onRight && !onLeft) || e.button > 0 || (e.target as HTMLElement).closest('input, .poll, .react-chips, .quick-bar')) return
        st.current = { x: e.clientX, y: e.clientY, on: false, t: e.target as HTMLElement, dx: 0, id: e.pointerId }
      }}
      onPointerMove={(e) => {
        const s = st.current
        if (!s || e.pointerId !== s.id) return
        const ddx = e.clientX - s.x, ddy = e.clientY - s.y
        if (!s.on) {
          const horiz = Math.abs(ddx) > 12 && Math.abs(ddx) > Math.abs(ddy) * 2
          if (horiz && (ddx > 0 ? onRight : onLeft)) {
            s.on = true
            if (ddx < 0) setPinnedNow(!!leftPinned?.(s.t))
            try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* rien */ }
          } else if (Math.abs(ddy) > 10 || horiz) { st.current = null; return }
          else return
        }
        // le sens est fixé au départ : on ne repasse pas de l'autre côté
        s.dx = s.dx > 0 || (s.dx === 0 && ddx > 0) ? Math.max(0, elastic(ddx)) : Math.min(0, -elastic(-ddx))
        setDx(Math.max(-(TRIGGER + 30), Math.min(s.dx, TRIGGER + 30)))
      }}
      onPointerUp={() => end(true)} onPointerCancel={() => end(false)}>
      {dx > 0 && <span className={`swipe-icon${p >= 1 ? ' ready' : ''}`} style={{ opacity: p, transform: `translateY(-50%) scale(${0.5 + 0.5 * p})` }} aria-hidden><IconReply /></span>}
      {dx < 0 && <span className={`swipe-icon right${p >= 1 ? ' ready' : ''}`} style={{ opacity: p, transform: `translateY(-50%) scale(${0.5 + 0.5 * p})` }} aria-hidden><IconPin size={16} filled={!pinnedNow} /></span>}
      <div className="swipe-body" style={dx ? { transform: `translateX(${dx}px)` } : undefined}>{children}</div>
    </div>
  )
}

/** Chargement : quelques bulles grises qui pulsent */
export function ChatSkeleton() {
  return <div className="skeleton-chat" aria-label="Chargement…">
    {[62, 40, 75, 34, 55, 48].map((w, i) => <div key={i} className={`sk-bubble${i % 3 === 1 ? ' mine' : ''}`} style={{ width: `${w}%`, animationDelay: `${i * 80}ms` }} />)}
  </div>
}

/** Séparateur de jour : « Aujourd'hui », « Hier », « lundi 24 novembre » */
export function dayLabel(iso: string) {
  const d = new Date(iso), t = new Date()
  const days = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400e3)
  if (days === 0) return "Aujourd'hui"
  if (days === 1) return 'Hier'
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== t.getFullYear() ? { year: 'numeric' } : {}) })
}

export type Item = { key: string; m?: Message; p?: Pending; author: string | null; created_at: string }
/** Même auteur, à moins de 5 minutes d'écart : même bulle */
export const follows = (prev: Item, it: Item) =>
  !!it.author && prev.author === it.author && Date.parse(it.created_at) - Date.parse(prev.created_at) < 5 * 60_000
