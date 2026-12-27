import type { List, ListItem } from './supabase'
import { itemStatus } from './tools'

export type Section = { cat: string | null; items: ListItem[] }

const pos = (i: ListItem) => i.position ?? i.id

/** Éléments rangés par catégorie (sans catégorie d'abord), chacune dans l'ordre choisi */
export function sections(list: List | null, items: ListItem[]): Section[] {
  const cats = [...(list?.categories ?? [])]
  for (const i of items) if (i.category && !cats.includes(i.category)) cats.push(i.category)
  return [null, ...cats].map((cat) => ({
    cat, items: items.filter((i) => (i.category ?? null) === cat).sort((a, b) => pos(a) - pos(b) || a.id - b.id),
  }))
}

/** Position d'un élément placé entre deux voisins (ou en bout de catégorie) */
export function between(prev?: ListItem, next?: ListItem) {
  if (prev && next) return (pos(prev) + pos(next)) / 2
  if (prev) return pos(prev) + 1
  if (next) return pos(next) - 1
  return 1
}

/** Libellé court de la quantité : « 3 kg » (à prendre) ou « 25 % » (restant) */
export const qtyLabel = (i: ListItem) =>
  i.qty_kind === 'left' ? (i.level !== null ? `${i.level} %` : null) : i.quantity

/**
 * Case d'une catégorie : cochée si tout y est pris (par moi ou par d'autres), `some` si une partie seulement.
 * `targets` = éléments à basculer d'un coup : ce que personne n'a fini de prendre, ou, si tout est pris, mes propres coches
 * (celles des autres ne bougent jamais).
 */
export function categoryCheck(items: ListItem[], me: string) {
  const mine = items.filter((i) => i.list_claims.some((c) => c.user_id === me))
  const todo = items.filter((i) => !mine.includes(i) && !itemStatus(i.quantity, i.list_claims, i.qty_kind).done)
  return { checked: items.length > 0 && !todo.length, some: todo.length > 0 && todo.length < items.length, targets: todo.length ? todo : mine }
}
