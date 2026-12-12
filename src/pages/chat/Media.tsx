// Morceau du chat (src/pages/Chat.tsx), sorti pour garder des fichiers lisibles
import { type Message } from '../../lib/supabase'
import { hhmm } from '../../lib/format'
import { IconImage, IconPlay } from '../../components/Icons'
import { useLongPress } from '../../components/useLongPress'
import { Photo } from '../../components/Photo'
import { type PhotoRef } from '../../lib/media'
import { type Plain } from '../../lib/e2ee'
import { type Item } from './parts'

/** Photo ou vidéo (les anciens messages avec photo n'ont pas de media_kind) */
export const isPhotoMsg = (m: Message) => !!m.has_media && m.media_kind !== 'file'

export type Seg = { kind: 'one' | 'grid' | 'stub'; its: Item[]; j: number }

/** Photos / vidéos pas encore vues : une seule vignette, touche = plein écran façon Snap (ensuite elles s'affichent) */
export function SnapStub({ ms, plainOf, onOpen }: { ms: Message[]; plainOf: (m: Message) => Plain | undefined; onOpen: () => void }) {
  const vids = ms.filter((m) => m.media_kind === 'video' || plainOf(m)?.photo?.v).length
  const pics = ms.length - vids
  const one = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`
  const label = !vids ? (pics > 1 ? one(pics, 'photo') : 'Photo') : !pics ? (vids > 1 ? one(vids, 'vidéo') : 'Vidéo') : `${one(pics, 'photo')} et ${one(vids, 'vidéo')}`
  const ready = ms.some((m) => plainOf(m)?.photo)
  return (
    <button className={`snap-stub${vids && !pics ? ' video' : ''}`} onClick={(e) => { e.stopPropagation(); if (ready) onOpen() }}>
      <span className="snap-stub-icon">{vids && !pics ? <IconPlay size={18} /> : <IconImage size={18} />}</span>
      <span className="snap-stub-text"><b>{label}</b><small>{ready ? 'Touche pour voir' : '🔒 Déchiffrement…'}</small></span>
      <span className="msg-meta">{hhmm(new Date(ms[ms.length - 1].created_at))}</span>
    </button>
  )
}

/** 3 photos ou plus d'affilée : grille des 4 premières (+N sur la 4e) ; toucher = visionneuse, appui long = menu de cette photo */
export function PhotoGrid({ ms, plainOf, mine, last, at, onPhoto, onMenu }: {
  ms: Message[]; plainOf: (m: Message) => Plain | undefined; mine: boolean; last: boolean; at: string
  onPhoto: (p: PhotoRef) => void; onMenu: (m: Message) => void
}) {
  return (
    <div className={`line has-photo photo-grid n${Math.min(4, ms.length)}`}>
      {ms.slice(0, 4).map((m, i) => <GridTile key={m.id} m={m} photo={plainOf(m)!.photo!} more={i === 3 ? ms.length - 4 : 0} onPhoto={onPhoto} onMenu={onMenu} />)}
      <span className="msg-meta photo-meta">{hhmm(new Date(at))}{mine && last && <span className="tick" aria-label="Envoyé">✓</span>}</span>
    </div>
  )
}
export function GridTile({ m, photo, more, onPhoto, onMenu }: { m: Message; photo: PhotoRef; more: number; onPhoto: (p: PhotoRef) => void; onMenu: (m: Message) => void }) {
  const press = useLongPress(() => onMenu(m), () => {})
  return <div className="grid-tile" {...press}><Photo photo={photo} square more={more} onOpen={() => onPhoto(photo)} /></div>
}
