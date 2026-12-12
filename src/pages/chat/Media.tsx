// Morceau du chat (src/pages/Chat.tsx), sorti pour garder des fichiers lisibles
import { type Message } from '../../lib/supabase'
import { hhmm } from '../../lib/format'
import { useLongPress } from '../../components/useLongPress'
import { Photo } from '../../components/Photo'
import { type PhotoRef } from '../../lib/media'
import { type Plain } from '../../lib/e2ee'
import { type Item } from './parts'

/** Photo ou vidéo (les anciens messages avec photo n'ont pas de media_kind) */
export const isPhotoMsg = (m: Message) => !!m.has_media && m.media_kind !== 'file'

export type Seg = { kind: 'one' | 'grid'; its: Item[]; j: number }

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
