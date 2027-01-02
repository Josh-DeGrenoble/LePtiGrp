/** Rappel « reste à prendre » d'un pense-bête envoyé dans le chat : ce que personne n'a encore pris.
 *  Liste figée à l'envoi (notif, hors ligne) ; la carte du chat, elle, suit le pense-bête (todoLive.ts) */
import type { TodoRef } from './crypto/core'
import type { List, ListItem } from './supabase'
import { sections } from './notes'
import { itemStatus } from './tools'

/** Au-delà, la carte dit « + N autres » (et le message reste court) */
export const TODO_MAX = 30

/** Ce qui manque encore : « 2 kg » sur 3 kg dont 1 déjà pris, « beaucoup », « 25 % restant », ou rien */
function missing(i: ListItem) {
  if (i.qty_kind === 'left') return i.level !== null ? `${i.level} % restant` : ''
  const { left, got } = itemStatus(i.quantity, i.list_claims, i.qty_kind)
  const q = i.quantity?.trim() ?? ''
  return left !== null && got > 0 ? q.replace(/^[\d.,]+/, left.toLocaleString('fr-FR')) : q
}

/** Éléments pas encore pris, dans l'ordre du pense-bête ; null si tout est pris */
export function todoOf(list: List, items: ListItem[]): TodoRef | null {
  const rest = sections(list, items).flatMap((s) => s.items).filter((i) => !itemStatus(i.quantity, i.list_claims, i.qty_kind).done)
  return rest.length ? { l: list.id, n: list.name, i: rest.slice(0, TODO_MAX).map((i) => ({ x: i.content.slice(0, 80), q: missing(i).slice(0, 30) })), r: Math.max(0, rest.length - TODO_MAX) } : null
}

export const todoLine = (i: TodoRef['i'][number]) => (i.q ? `${i.x} (${i.q})` : i.x)
export const todoMore = (n: number) => `+ ${n} autre${n > 1 ? 's' : ''}`

/** Texte du message (notif, aperçu, copie, anciennes versions de l'appli) */
export function todoText(t: TodoRef) {
  if (t.i.length === 1 && !t.r) return `📝 ${t.n}, reste à prendre : ${todoLine(t.i[0])}`
  return [`📝 ${t.n}, reste à prendre :`, ...t.i.map((i) => `• ${todoLine(i)}`), ...(t.r ? [todoMore(t.r)] : [])].join('\n').slice(0, 4000)
}
