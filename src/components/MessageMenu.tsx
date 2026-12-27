import { useEffect, useState, type ReactNode } from 'react'
import { useBackClose } from '../lib/backClose'
import { Avatar } from './Avatar'
import { IconReply, IconCopy, IconPin, IconTrash, IconSmilePlus, IconCheck, IconEye, IconDown, IconDownload, IconSmile } from './Icons'
import { ListenRow } from './ListenRow'
import { remaining } from '../lib/format'
import { canSpeak } from '../lib/speak'

const PIN_DURATIONS: { label: string; ms: number | null }[] = [
  { label: '1 h', ms: 3600e3 },
  { label: '1 jour', ms: 86400e3 },
  { label: '1 sem.', ms: 7 * 86400e3 },
  { label: 'Toujours', ms: null },
]

export type Reader = { id: string; name: string; avatar_url?: string | null }

/**
 * Appui long sur un message : le message passe au premier plan (fond flouté), avec au-dessus les réactions
 * et en dessous les actions. Épingler déplie les durées sur place ; « Lu par » montre qui l'a vu.
 */
export function MessageMenu({ open, onClose, mine, author, at, preview, emojis, picked, onReact, onAllEmojis,
  onReply, onCopy, listen, pin, onDelete, readers, download, reacts = [] }: {
  open: boolean; onClose: () => void; mine: boolean; author: string; at: string; preview: ReactNode
  emojis: string[]; picked?: string; onReact: (e: string) => void; onAllEmojis: () => void
  onReply?: () => void; onCopy?: () => void
  /** texte à lire à voix haute */
  listen?: string
  pin?: { pinned: boolean; until: string | null; onPin: (until: Date | null) => void; onUnpin: () => void }
  onDelete?: () => void
  /** photo / vidéo / fichier : enregistrer sur le téléphone ; `all` = toute la grille en .zip */
  download?: { label: string; run: () => void; all?: { n: number; run: () => void } }
  /** null = pas d'info de lecture (message des autres, filtre…) */
  readers: Reader[] | null
  /** qui a mis quel smiley (moi en premier) */
  reacts?: (Reader & { emoji: string })[]
}) {
  useBackClose(open, onClose)
  const [pinOpen, setPinOpen] = useState(false)
  const [pinDate, setPinDate] = useState('')
  const [seenOpen, setSeenOpen] = useState(false)
  const [reactOpen, setReactOpen] = useState(false)
  // le doigt qui a ouvert le menu se relève dessus : on ignore les touches des 350 premières ms
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!open) { setReady(false); setPinOpen(false); setSeenOpen(false); setReactOpen(false); setPinDate(''); return }
    const t = setTimeout(() => setReady(true), 350)
    return () => clearTimeout(t)
  }, [open])
  if (!open) return null
  const list = picked && !emojis.includes(picked) ? [picked, ...emojis] : emojis
  const d = new Date(at)
  const when = `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
  return (
    <div className="mm-backdrop" onClick={onClose} style={ready ? undefined : { pointerEvents: 'none' }} role="dialog" aria-label="Actions sur le message">
      <div className={`mm${mine ? ' mine' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="mm-emojis">
          {list.map((e) => <button key={e} className={`react-pick${picked === e ? ' on' : ''}`} onClick={() => onReact(e)} aria-label={`Réagir ${e}`}>{e}</button>)}
          <button className="react-pick more" onClick={onAllEmojis} aria-label="Tous les smileys"><IconSmilePlus size={24} /></button>
        </div>

        <div className="mm-bubble">
          <div className="mm-head"><b>{mine ? 'Toi' : author}</b><span>{when}</span></div>
          <div className="mm-body">{preview}</div>
          {pin?.pinned && <div className="mm-pinned"><IconPin size={14} filled /> {pin.until ? `Épinglé encore ${remaining(pin.until)}` : 'Épinglé sans limite'}</div>}
        </div>

        <div className="mm-actions">
          {onReply && <button className="mm-row" onClick={onReply}><IconReply size={20} /><span>Répondre</span></button>}
          {download && <button className="mm-row" onClick={download.run}><IconDownload size={20} /><span>{download.label}</span></button>}
          {download?.all && <button className="mm-row" onClick={download.all.run}><IconDownload size={20} /><span>Tout télécharger ({download.all.n})</span></button>}
          {listen && canSpeak() && <ListenRow text={listen} />}
          {onCopy && <button className="mm-row" onClick={onCopy}><IconCopy size={20} /><span>Copier le texte</span></button>}
          {pin && <>
            <button className={`mm-row${pinOpen ? ' open' : ''}`} onClick={() => setPinOpen((o) => !o)} aria-expanded={pinOpen}>
              <IconPin size={20} filled={pin.pinned} /><span>{pin.pinned ? "Modifier l'épinglage" : 'Épingler'}</span>
              <span className="mm-chev"><IconDown size={18} /></span>
            </button>
            {pinOpen && <div className="mm-sub">
              <div className="mm-chips">
                {PIN_DURATIONS.map((x) => <button key={x.label} className="mm-chip" onClick={() => pin.onPin(x.ms ? new Date(Date.now() + x.ms) : null)}>{x.label}</button>)}
              </div>
              <div className="mm-date">
                <input type="datetime-local" value={pinDate} onChange={(e) => setPinDate(e.target.value)} aria-label="Épingler jusqu'au" />
                <button className="mm-chip ok" disabled={!pinDate || new Date(pinDate) <= new Date()} onClick={() => pin.onPin(new Date(pinDate))}><IconCheck size={16} /></button>
              </div>
              {pin.pinned && <button className="mm-chip wide" onClick={pin.onUnpin}>Désépingler</button>}
            </div>}
          </>}
          {reacts.length > 0 && <>
            <button className={`mm-row${reactOpen ? ' open' : ''}`} onClick={() => setReactOpen((o) => !o)} aria-expanded={reactOpen}>
              <IconSmile size={20} /><span>{reacts.length > 1 ? `${reacts.length} réactions` : '1 réaction'}</span>
              <span className="mm-emo">{[...new Set(reacts.map((r) => r.emoji))].slice(0, 5).join('')}</span>
            </button>
            {reactOpen && <div className="mm-sub mm-reacts">{reacts.map((r) => <span key={r.id}><Avatar name={r.name} url={r.avatar_url} size={24} /><span className="mm-rname">{r.name}</span><span className="mm-remo">{r.emoji}</span></span>)}</div>}
          </>}
          {readers && <>
            <button className={`mm-row${seenOpen ? ' open' : ''}`} onClick={() => setSeenOpen((o) => !o)} disabled={!readers.length} aria-expanded={seenOpen}>
              <IconEye size={20} /><span>{readers.length ? `Lu par ${readers.length}` : 'Pas encore lu'}</span>
              {readers.length > 0 && <span className="mm-avs">{readers.slice(0, 4).map((r) => <Avatar key={r.id} name={r.name} url={r.avatar_url} size={20} />)}</span>}
            </button>
            {seenOpen && <div className="mm-sub mm-readers">{readers.map((r) => <span key={r.id}><Avatar name={r.name} url={r.avatar_url} size={24} />{r.name}</span>)}</div>}
          </>}
          {onDelete && <button className="mm-row danger" onClick={onDelete}><IconTrash size={20} /><span>Supprimer</span></button>}
        </div>
      </div>
    </div>
  )
}
