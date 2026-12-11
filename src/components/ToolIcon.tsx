import { IconCalendar, IconGift, IconList, IconMoney, IconPoll } from './Icons'
import type { ToolKind } from '../lib/tools'

/** `emoji` : logo propre à l'élément (type de sondage), à la place de l'icône de l'outil */
export function ToolIcon({ kind, size = 22, emoji }: { kind: ToolKind; size?: number; emoji?: string }) {
  if (emoji) return <span className="tool-emoji" style={{ fontSize: size * 0.9, width: size, height: size }} aria-hidden>{emoji}</span>
  return kind === 'santa' ? <IconGift size={size} /> : kind === 'calendar' ? <IconCalendar size={size} /> : kind === 'notes' ? <IconList size={size} /> : kind === 'accounts' ? <IconMoney size={size} /> : <IconPoll size={size} />
}
