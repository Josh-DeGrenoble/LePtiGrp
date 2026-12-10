import { useBackClose } from '../lib/backClose'
import { Avatar } from './Avatar'
import { ZoomImage } from './ZoomImage'
import { IconClose, IconPencil } from './Icons'

/** Photo de profil / de groupe en grand (zoom à deux doigts pour une vraie photo). Balayer vers le bas ou retour = fermer. */
export function AvatarViewer({ name, url, group, onClose, onEdit }: {
  name: string; url: string | null | undefined; group?: boolean; onClose: () => void; onEdit?: () => void
}) {
  useBackClose(true, onClose)
  const photo = url && !url.startsWith('emoji:')
  const big = Math.min(window.innerWidth, window.innerHeight) * 0.72
  return (
    <div className="avatar-viewer" role="dialog" aria-label={name} onClick={onClose}>
      <div className="avatar-viewer-bar" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn" onClick={onClose} aria-label="Fermer"><IconClose size={22} /></button>
        <span>{name}</span>
        {onEdit ? <button className="icon-btn" onClick={onEdit} aria-label="Modifier"><IconPencil size={20} /></button> : <span className="icon-btn" />}
      </div>
      {photo
        ? <div className="avatar-viewer-photo" onClick={(e) => e.stopPropagation()}><ZoomImage src={url} alt={name} /></div>
        : <div className="avatar-viewer-big pop-in"><Avatar name={name} url={url} size={big} group={group} /></div>}
    </div>
  )
}
