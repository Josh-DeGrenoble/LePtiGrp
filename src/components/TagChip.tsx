import type { Tag } from '../lib/supabase'
import { textOn } from '../lib/accent'

/** Pastille de tag ; `filled` = sélectionnée (fond plein) */
export function TagChip({ tag, onClick, filled }: { tag: Tag; onClick?: () => void; filled?: boolean }) {
  const style = filled
    ? { background: tag.color, color: textOn(tag.color), borderColor: tag.color }
    // texte assombri (ou éclairci en mode sombre) pour rester lisible sur le fond pâle
    : { background: tag.color + '33', color: `color-mix(in srgb, ${tag.color} 62%, var(--text))`, borderColor: tag.color }
  return onClick
    ? <button type="button" className="chip" style={style} onClick={onClick} aria-pressed={filled}>{tag.name}</button>
    : <span className="chip" style={style}>{tag.name}</span>
}
