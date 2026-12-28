import type { Message } from '../../lib/supabase'

/** Les messages déjà affichés rejoignent-ils le dernier paquet reçu (au moins un en commun ou plus récent que son début) ? */
export const touches = (prev: Pick<Message, 'created_at'>[], last: Pick<Message, 'created_at'>[]) =>
  !last.length || prev.some((m) => m.created_at >= last[0].created_at)

/** Dernier paquet du serveur (`size` messages au plus) + les plus anciens déjà chargés. S'il en manque entre les deux
 *  (plus de `size` messages arrivés depuis la dernière visite), les anciens sont oubliés : ils reviendront en remontant,
 *  sinon ceux du milieu ne s'afficheraient jamais. */
export function joinHistory<M extends Pick<Message, 'created_at'>>(prev: M[], last: M[], size: number): M[] {
  if (last.length < size || !touches(prev, last)) return last
  return [...prev.filter((m) => m.created_at < last[0].created_at), ...last]
}
