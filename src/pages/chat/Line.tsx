// Morceau du chat (src/pages/Chat.tsx), sorti pour garder des fichiers lisibles
import { linkify } from '../../lib/linkify'
import { PollCard } from '../../components/PollCard'
import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { isPinned, type Member, type Message } from '../../lib/supabase'
import { cancelPending, retryPending, type Pending } from '../../lib/network'
import { hhmm, remaining, deletedLabel, toolLine } from '../../lib/format'
import { Avatar } from '../../components/Avatar'
import { colorOf } from '../../lib/avatarColor'
import { IconPin, IconMore, IconSmilePlus } from '../../components/Icons'
import { ToolIcon } from '../../components/ToolIcon'
import { useLongPress } from '../../components/useLongPress'
import { Photo } from '../../components/Photo'
import { type PhotoRef } from '../../lib/media'
import { DebtCard } from '../../components/DebtCard'
import { TodoCard } from '../../components/TodoCard'
import { FileCard } from '../../components/FileCard'
import { VoiceCard } from '../../components/Voice'
import { type Plain, type ReplyRef } from '../../lib/e2ee'
import { LongText, type OnRead } from './LongText'
import { usePollEmoji, withPollEmoji } from '../../lib/polls'

export type Reaction = { message_id: number; user_id: string; emoji: string }
export const TOOL_PATH = { list: 'notes', ledger: 'accounts', poll: 'polls', event: 'calendar', santa: 'santa' } as const
export const TOOL_KIND = TOOL_PATH

/** Réactions proposées à l'appui court sur un message */
export const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🎉']
/** Citation du message auquel on répond (dans la bulle, ou au-dessus de la zone de saisie) */
export function Quote({ r, name, onClick }: { r: ReplyRef; name: string; onClick?: () => void }) {
  return <button type="button" className="reply-quote" onClick={onClick} style={{ ['--q' as string]: name === 'Toi' ? 'var(--primary)' : colorOf(name) }}>
    <b>{name}</b><span>{r.x}</span>
  </button>
}

/** Appui court sur un message : rangée de smileys + épingler, juste sous la bulle (les touches des 350 premières ms sont ignorées) */
export function QuickBar({ mine, indent, picked, pinned, canPin, onReact, onPin, onMore, onAll }: {
  mine: boolean; indent: boolean; picked?: string; pinned: boolean; canPin: boolean
  onReact: (e: string) => void; onPin: () => void; onMore: () => void; onAll: () => void
}) {
  // smiley choisi hors des réactions rapides : affiché en premier pour pouvoir le retirer
  const list = picked && !EMOJIS.includes(picked) ? [picked, ...EMOJIS] : EMOJIS
  const [ready, setReady] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })  // message en bas de l'écran : la rangée reste visible
    const t = setTimeout(() => setReady(true), 350)
    return () => clearTimeout(t)
  }, [])
  return (
    <div ref={ref} className={`quick-bar${mine ? ' mine' : ''}${indent ? ' indent' : ''}`} style={ready ? undefined : { pointerEvents: 'none' }}>
      <div className="quick-emojis">
        {list.map((e) => <button key={e} className={`react-pick${picked === e ? ' on' : ''}`} onClick={() => onReact(e)} aria-label={`Réagir ${e}`}>{e}</button>)}
        <button className="react-pick more" onClick={onAll} aria-label="Tous les smileys"><IconSmilePlus size={24} /></button>
        <button className="react-pick more" onClick={onMore} aria-label="Plus d'options"><IconMore size={22} /></button>
      </div>
      {canPin && <button className="quick-pin" onClick={onPin}><IconPin size={16} filled={pinned} /> {pinned ? 'Désépingler' : 'Épingler'}</button>}
    </div>
  )
}

/** Petits avatars sous le dernier message lu par chacun (touche = qui et quand) */
export function SeenRow({ who, onOpen }: { who: Member[]; onOpen: () => void }) {
  const MAX = 6
  const names = who.map((r) => r.profiles!.display_name)
  return (
    <button className="seen-row pop-in" onClick={onOpen} aria-label={`Vu par ${names.join(', ')}`}>
      {who.slice(0, MAX).map((r) => <span key={r.user_id} className="seen-av"><Avatar name={r.profiles!.display_name} url={r.profiles!.avatar_url} size={16} /></span>)}
      {who.length > MAX && <small>+{who.length - MAX}</small>}
    </button>
  )
}

/** Pastilles de réactions sous un message ou un album (toucher = qui a réagi) */
export function ReactChips({ reactions, me, onReactions }: { reactions: Reaction[]; me: string; onReactions: (emoji: string | null) => void }) {
  const counts = new Map<string, { n: number; mine: boolean }>()
  for (const r of reactions) { const x = counts.get(r.emoji) ?? { n: 0, mine: false }; counts.set(r.emoji, { n: x.n + 1, mine: x.mine || r.user_id === me }) }
  if (!counts.size) return null
  return <div className="react-chips">
    {[...counts].map(([e, x]) => <button key={e} className={`react-chip${x.mine ? ' mine' : ''}`} onClick={() => onReactions(counts.size > 1 ? e : null)} aria-label={`Voir qui a réagi ${e}`}>{e}{x.n > 1 && <small>{x.n}</small>}</button>)}
  </div>
}

export type LineProps = {
  m: Message; plain: Plain | undefined; mine: boolean; names: Map<string, string>; onMenu: () => void; onPhoto: (p: PhotoRef) => void; last: boolean
  onTap: () => void; reactions: Reaction[]; me: string; onReactions: (emoji: string | null) => void
  replyName: (uid: string | null) => string; onJump: (key: string) => void; gone: (key: string) => boolean
  /** long message : ouvre la lecture en entier */
  onRead: OnRead
  minute: number
}
/** Redessinée seulement si son message, son texte, ses réactions ou ses noms changent (pas à chaque action dans le chat).
 *  Les fonctions passées ne visent que ce message ou des setters stables : on ne les compare pas (onJump passe par une ref). */
export const sameLine = (a: LineProps, b: LineProps) => a.m === b.m && a.mine === b.mine && a.last === b.last && a.me === b.me && a.names === b.names
  && (a.plain === b.plain || (!!a.plain && !!b.plain && a.plain.status === b.plain.status && a.plain.text === b.plain.text && a.plain.status === 'legacy'))
  && a.reactions.length === b.reactions.length && a.reactions.every((r, i) => r.user_id === b.reactions[i].user_id && r.emoji === b.reactions[i].emoji)
  && (!a.plain?.reply || a.gone(a.plain.reply.c) === b.gone(a.plain.reply.c))
  && (!isPinned(b.m) || a.minute === b.minute)
/** Une ligne d'une bulle = un message (appui long : épingler, supprimer…) ; petite coche quand il est arrivé */
export const Line = memo(LineView, sameLine)
export function LineView({ m, plain, mine, names, onMenu, onPhoto, last, onTap, reactions, me, onReactions, replyName, onJump, gone, onRead }: LineProps) {
  // appui court = réagir / épingler (sauf sur une photo, un sondage, un lien ou un bouton) ; appui long = toutes les options
  const press = useLongPress(onMenu, (e) => { if (!(e.target as HTMLElement).closest('button, a, input, .lm-cut, .poll, .photo, .file-card, .react-chips')) onTap() })
  const pollEmoji = usePollEmoji(m.poll_id)  // logo du type de sondage dans « 📊 Sondage : … »
  const pinned = isPinned(m)
  const photo = plain?.photo
  const meta = <span className="msg-meta">{hhmm(new Date(m.created_at))}
    {mine && last && <span className="tick" aria-label="Envoyé">✓</span>}</span>
  // texte simple (ni sondage, ni comptes, ni pense-bête) : raccourci dans la bulle s'il est long
  const simple = !!plain && !!plain.text && plain.status !== 'locked' && plain.status !== 'invalid' && !plain.debts && !plain.todo && !m.poll_id
  if (m.deleted_at) return (
    <div className="line deleted"><div className="bubble-text"><i className="muted">🚫 {deletedLabel(m.media_kind)}{m.deleted_by && m.deleted_by !== m.author_id
      ? ` par ${m.deleted_by === me ? 'toi' : names.get(m.deleted_by) ?? 'un admin'}` : ''}</i>
      <span className="msg-meta">{hhmm(new Date(m.created_at))}</span></div></div>
  )
  return (
    <div className={`line${pinned ? ' pinned' : ''}${photo ? ' has-photo' : ''}`} tabIndex={0} {...press}>
      {plain?.reply && <Quote r={gone(plain.reply.c) ? { ...plain.reply, x: '🚫 Message supprimé' } : plain.reply} name={replyName(plain.reply.a)} onClick={() => onJump(plain.reply!.c)} />}
      {photo && <Photo photo={photo} onOpen={() => onPhoto(photo)} />}
      {plain?.file && (plain.file.a ? <VoiceCard f={plain.file} /> : <FileCard f={plain.file} />)}
      {plain?.expired && <div className="bubble-text"><i className="muted">⌛ {m.media_kind === 'video' ? 'Vidéo expirée' : 'Photo expirée'}</i>{!plain.text && <span className="msg-meta">{hhmm(new Date(m.created_at))}</span>}</div>}
      {simple ? <LongText text={plain.text} meta={meta} more={!!plain.part && plain.part.n > 1 && plain.part.i === 1} onRead={onRead}>{renderMentions(plain.text, names)}</LongText>
        : !(photo && !plain.text) && !(plain?.expired && !plain.text) && <div className="bubble-text">{!plain ? <i className="muted">🔒 Déchiffrement…</i>
        : plain.status === 'locked' ? <i className="muted">🔒 Message illisible : envoyé avant ton arrivée ou avec une ancienne phrase</i>
        : plain.status === 'invalid' ? <i className="muted">⚠️ Message altéré ou signature invalide</i>
        : plain.debts ? <DebtCard debts={plain.debts} me={me} conv={m.conversation_id} names={names} />
        : plain.todo ? <TodoCard todo={plain.todo} conv={m.conversation_id} at={m.created_at} />
        : renderMentions(m.poll_id ? withPollEmoji(plain.text, pollEmoji) : plain.text, names)}
        {meta}</div>}
      {photo && !plain.text && <span className="msg-meta photo-meta">{hhmm(new Date(m.created_at))}
        {mine && last && <span className="tick" aria-label="Envoyé">✓</span>}</span>}
      {m.poll_id && <PollCard pollId={m.poll_id} compact />}
      {pinned && <div className="pin-until"><IconPin size={12} filled /> {pinUntil(m.pinned_until)}</div>}
      <ReactChips reactions={reactions} me={me} onReactions={onReactions} />
    </div>
  )
}

/** « Épinglé jusqu'à 18h00 (encore 3h) », « jusqu'au ven. 28 nov., 18h00 », ou « sans limite » */
export function pinUntil(until: string | null) {
  if (!until) return 'Épinglé sans limite'
  const d = new Date(until)
  const today = d.toDateString() === new Date().toDateString()
  const when = today ? `à ${hhmm(d)}` : `au ${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}, ${hhmm(d)}`
  return `Épinglé jusqu'${when} (encore ${remaining(until)})`
}

/** Court, pour une carte d'activité : « Épinglé jusqu'au dim. 21 déc. » (fin à minuit = jusqu'à la veille au soir) */
function pinShort(until: string | null) {
  if (!until) return 'Épinglé'
  const d = new Date(until)
  if (d.getHours() || d.getMinutes()) return pinUntil(until)
  d.setDate(d.getDate() - 1)
  return `Épinglé jusqu'au ${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}`
}

/** Modif d'un pense-bête, d'un compte ou d'un sondage de la conv : petite carte centrée, touche = ouvre l'outil */
/** Création ou suppression d'un outil. `title` / `line` : version à jour, sinon celle du message. */
export function Activity({ m, who, onOpen, children, foot, title, line }: { m: Message; who: string; onOpen: () => void; children?: ReactNode; foot?: ReactNode; title?: string; line?: string | null }) {
  const pinned = isPinned(m)
  // div (pas button) : peut contenir un bouton (dispos d'un événement)
  return (
    <div role="button" tabIndex={0} className={`activity${pinned ? ' pinned' : ''}${children ? ' wide' : ''}`} onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen() }}>
      <span className="activity-head">
        {m.tool && <ToolIcon kind={TOOL_KIND[m.tool]} size={15} />}
        <b>{who}</b><span className="activity-tool">{title ?? m.tool_name}</span>
        <span className="msg-meta">{hhmm(new Date(m.created_at))}</span>
        {pinned && <span className="activity-pin" aria-label="Épinglé"><IconPin size={13} filled /></span>}
      </span>
      <span className="activity-lines"><span>{line || toolLine(m.content, m.tool)}</span></span>
      {children}
      {(pinned || foot) && <span className="activity-foot">{pinned ? <span className="pin-until">{pinShort(m.pinned_until)}</span> : <span />}{foot}</span>}
    </div>
  )
}

/** Met en évidence les @mentions connues et rend les liens cliquables */
export function renderMentions(text: string, names: Map<string, string>) {
  const tokens = ['tous', ...names.values()].sort((a, b) => b.length - a.length).map(escapeRe)
  if (!tokens.length) return linkify(text)
  const re = new RegExp(`(@(?:${tokens.join('|')}))`, 'g')
  return text.split(re).map((part, i) => (i % 2 ? <span key={i} className="mention">{part}</span> : linkify(part, `l${i}-`)))
}
export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Envoi qui traîne : hors ligne, ou parti depuis plus de 2 secondes */
export function useSlow(since: string) {
  const [slow, setSlow] = useState(() => !navigator.onLine || Date.now() - Date.parse(since) > 2000)
  useEffect(() => {
    if (slow) return
    const t = setTimeout(() => setSlow(true), Math.max(0, 2000 - (Date.now() - Date.parse(since))))
    return () => clearTimeout(t)
  }, [slow, since])
  return slow
}

/** Message en cours d'envoi : affiché tout de suite comme les autres (fondu doux). L'état « en attente de réseau »
 *  n'apparaît que hors ligne ou si l'envoi traîne plus de 2 secondes ; en cas d'échec, Réessayer / Supprimer. */
export function PendingLine({ p, replyName, names, onRead }: { p: Pending; replyName: (uid: string | null) => string; names: Map<string, string>; onRead: OnRead }) {
  const slow = useSlow(p.created_at)
  const meta = <span className="msg-meta">{hhmm(new Date(p.created_at))}<span className="tick wait" aria-label="Envoi…">✓</span></span>
  return (
    <div className={`line new${p.failed ? ' failed' : slow ? ' slow' : ''}`}>
      {p.reply && <Quote r={p.reply} name={replyName(p.reply.a)} />}
      {p.photo && <Photo photo={p.photo} />}
      {p.file && (p.file.a ? <VoiceCard f={p.file} /> : <FileCard f={p.file} />)}
      {/* même mise en page que le message envoyé (heure + coche grisée) : rien ne bouge quand il arrive */}
      {p.content && (p.debts || p.todo ? <div className="bubble-text">{p.debts ? <DebtCard debts={p.debts} me={p.author_id ?? ''} conv={p.conversation_id} /> : <TodoCard todo={p.todo!} conv={p.conversation_id} at={p.created_at} />}{meta}</div>
        : <LongText text={p.content} meta={meta} more={p.part?.i === 1} onRead={onRead}>{renderMentions(p.content, names)}</LongText>)}
      {p.failed ? <>
        <div className="line-status">⚠️ Non envoyé</div>
        <div className="pending-actions">
          <button onClick={() => retryPending(p.client_id)}>Réessayer</button>
          <button onClick={() => cancelPending(p.client_id)}>Supprimer</button>
        </div>
      </> : slow && <div className="line-status">
        <span className="spinner" aria-hidden /> {navigator.onLine ? 'Envoi…' : 'En attente de réseau'}
        <button className="pending-cancel" onClick={() => cancelPending(p.client_id)}>Annuler</button>
      </div>}
    </div>
  )
}
