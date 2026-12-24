// Regroupement des messages en bulles, et des photos / vidéos envoyées à la suite en albums
import { isPinned, type Member, type Message } from '../../lib/supabase'
import { type Plain } from '../../lib/e2ee'
import { type Pending } from '../../lib/network'

export type Item = { key: string; m?: Message; p?: Pending; author: string | null; created_at: string }
/** Même auteur, à moins de 5 minutes d'écart : même bulle */
export const follows = (prev: Item, it: Item) =>
  !!it.author && prev.author === it.author && Date.parse(it.created_at) - Date.parse(prev.created_at) < 5 * 60_000

export type Seg = { kind: 'one' | 'grid'; its: Item[]; j: number }

/** Deux photos d'affilée restent dans le même album jusqu'à une heure d'écart (5 min pour les autres messages) */
const ALBUM_GAP = 60 * 60_000

/** Photo ou vidéo seule : sans texte ni citation, ni épinglée, supprimée ou en échec d'envoi */
export function isBarePhoto(it: Item, plain: Plain | undefined) {
  if (it.p) return !!it.p.photo && !it.p.content && !it.p.reply && !it.p.failed
  if (!it.m || it.m.deleted_at || isPinned(it.m)) return false
  return !!plain?.photo && !plain.text && !plain.reply
}

/** `it` continue l'album de `prev` (les deux sont voisins dans le fil) : même personne, même jour, moins d'une heure */
export const sameAlbum = (prev: Item, it: Item, bare: (x: Item) => boolean) =>
  bare(prev) && bare(it) && (follows(prev, it) || (!!it.author && prev.author === it.author
    && new Date(prev.created_at).toDateString() === new Date(it.created_at).toDateString()
    && Date.parse(it.created_at) - Date.parse(prev.created_at) < ALBUM_GAP))

/** Un « vu » au milieu d'un album descend sous sa dernière photo reçue : il ne coupe pas l'album */
export function seenAfterAlbums(items: Item[], seenBy: Map<number, Member[]>, bare: (x: Item) => boolean) {
  const out = new Map<number, Member[]>()
  let carry: Member[] = []
  items.forEach((it, i) => {
    if (!it.m) return
    const who = [...carry, ...(seenBy.get(it.m.id) ?? [])]
    carry = []
    if (!who.length) return
    const next = items[i + 1]
    if (next?.m && sameAlbum(it, next, bare)) carry = who
    else out.set(it.m.id, who)
  })
  return out
}

/** Dans une bulle : 2 photos ou plus à la suite forment un album */
export function segsOf(g: Item[], bare: (x: Item) => boolean): Seg[] {
  const out: Seg[] = []
  for (let j = 0; j < g.length;) {
    let k = j + 1
    while (k < g.length && sameAlbum(g[k - 1], g[k], bare)) k++
    out.push({ kind: k - j > 1 ? 'grid' : 'one', its: g.slice(j, k), j })
    j = k
  }
  return out
}
