import type { Tag } from '../lib/supabase'
import { textOn } from '../lib/accent'

/** Pastille de couleur d'un cercle d'amis (ou d'un groupe) ; `filled` = sélectionnée (fond plein) */
export function TagChip({ tag, onClick, filled }: { tag: Tag; onClick?: () => void; filled?: boolean }) {
  const style = filled
    ? { background: tag.color, color: textOn(tag.color), borderColor: tag.color }
    // texte de la couleur du cercle, comme sur la page Cercles (choix de Jo, 12/12)
    : { background: tag.color + '33', color: tag.color, borderColor: tag.color }
  return onClick
    ? <button type="button" className="chip" style={style} onClick={onClick} aria-pressed={filled}>{tag.name}</button>
    : <span className="chip" style={style}>{tag.name}</span>
}
