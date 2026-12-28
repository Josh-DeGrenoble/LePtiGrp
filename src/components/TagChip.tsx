import type { Tag } from '../lib/supabase'
import { textOn } from '../lib/accent'
import { IconUsers } from './Icons'

/** Pastille de tag ; `filled` = sélectionnée (fond plein) */
export function TagChip({ tag, onClick, filled }: { tag: Tag; onClick?: () => void; filled?: boolean }) {
  const style = filled
    ? { background: tag.color, color: textOn(tag.color), borderColor: tag.color }
    // texte de la couleur du tag, comme sur la page Tags (choix de Jo, 12/12)
    : { background: tag.color + '33', color: tag.color, borderColor: tag.color }
  return onClick
    ? <button type="button" className="chip" style={style} onClick={onClick} aria-pressed={filled}>{tag.name}</button>
    : <span className="chip" style={style}>{tag.name}</span>
}

/** Tag automatique d'un cercle d'amis : neutre, avec l'icône des cercles, pour le distinguer de mes tags */
export function CircleChip({ name, onClick, pressed }: { name: string; onClick?: () => void; pressed?: boolean }) {
  const content = <><IconUsers size={12} /><span>{name}</span></>
  return onClick
    ? <button type="button" className="chip circle-chip" onClick={onClick} aria-pressed={pressed}>{content}</button>
    : <span className="chip circle-chip">{content}</span>
}
