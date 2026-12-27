// Morceau du chat (src/pages/Chat.tsx), sorti pour garder des fichiers lisibles
import { type Message } from '../../lib/supabase'
import { hhmm } from '../../lib/format'
import { useLongPress } from '../../components/useLongPress'
import { Photo } from '../../components/Photo'
import { type PhotoRef } from '../../lib/media'
import { cancelPending } from '../../lib/network'
import { type Item } from './album'
import { ReactChips, useSlow, type Reaction } from './Line'

/** Photo ou vidéo (les anciens messages avec photo n'ont pas de media_kind) */
export const isPhotoMsg = (m: Message) => !!m.has_media && m.media_kind !== 'file'

/** 2 photos ou plus d'affilée : grille des 4 premières (+N sur la 4e) ; toucher = visionneuse, appui long = menu de cette photo.
 *  Les photos en cours d'envoi y sont déjà ; les réactions de tout l'album sont réunies dessous. */
export function PhotoGrid({ its, photoOf, mine, last, reactions, me, onPhoto, onMenu, onReactions }: {
  its: Item[]; photoOf: (it: Item) => PhotoRef; mine: boolean; last: boolean; reactions: Reaction[]; me: string
  onPhoto: (p: PhotoRef) => void; onMenu: (m: Message) => void; onReactions: (emoji: string | null) => void
}) {
  const waiting = its.filter((it) => it.p)
  return <>
    <div className={`line has-photo photo-grid n${Math.min(4, its.length)}`}>
      {its.slice(0, 4).map((it, i) => <GridTile key={it.key} it={it} photo={photoOf(it)} rest={i === 3 ? its.slice(4) : []} onPhoto={onPhoto} onMenu={onMenu} />)}
      <span className="msg-meta photo-meta">{hhmm(new Date(its[its.length - 1].created_at))}{mine && last && (waiting.length
        ? <span className="tick wait" aria-label="Envoi…">✓</span> : <span className="tick" aria-label="Envoyé">✓</span>)}</span>
    </div>
    {waiting.length > 0 && <AlbumStatus key={waiting[0].key} waiting={waiting} />}
    <ReactChips reactions={reactions} me={me} onReactions={onReactions} />
  </>
}
function GridTile({ it, photo, rest, onPhoto, onMenu }: { it: Item; photo: PhotoRef; rest: Item[]; onPhoto: (p: PhotoRef) => void; onMenu: (m: Message) => void }) {
  const press = useLongPress(() => { if (it.m) onMenu(it.m) }, () => {})
  return <div className="grid-tile" data-key={it.key} data-mid={it.m?.id} {...press}>
    <Photo photo={photo} square more={rest.length} onOpen={it.m ? () => onPhoto(photo) : undefined} />
    {/* photos derrière le « +N » : repère pour y revenir depuis une citation */}
    {rest.map((x) => <span key={x.key} className="grid-anchor" data-key={x.key} />)}
  </div>
}
/** Sous l'album, si l'envoi traîne ou sans réseau */
function AlbumStatus({ waiting }: { waiting: Item[] }) {
  const slow = useSlow(waiting[0].created_at)
  if (!slow) return null
  return <div className="line-status">
    <span className="spinner" aria-hidden /> {navigator.onLine ? 'Envoi…' : 'En attente de réseau'} ({waiting.length})
    <button className="pending-cancel" onClick={() => waiting.forEach((it) => cancelPending(it.key))}>{waiting.length > 1 ? 'Tout annuler' : 'Annuler'}</button>
  </div>
}
