import { useEffect, useMemo, useState } from 'react'
import { supabase, type ConvSummary } from './supabase'
import { readCache, writeCache } from './network'

/** Nombre de membres de chacune de mes convs (avatar rond à 2, carré arrondi au-delà).
 *  Donné par my_conversations() (colonne members) ; sinon (SQL pas encore relancé) appel à conv_sizes(). */
export function useConvSizes(convs?: ConvSummary[]) {
  const [sizes, setSizes] = useState<Record<string, number>>(() => readCache('conv-sizes', {}))
  const inList = !!convs?.length && convs.every((c) => typeof c.members === 'number')
  const fromList = useMemo(() => inList ? Object.fromEntries(convs!.map((c) => [c.id, c.members!])) : null, [inList, convs])
  useEffect(() => {
    if (inList) return
    supabase.rpc('conv_sizes').then(({ data }) => {
      if (!data) return
      const map = Object.fromEntries((data as { id: string; members: number }[]).map((r) => [r.id, r.members]))
      setSizes(map); writeCache('conv-sizes', map)
    })
  }, [inList])
  return fromList ?? sizes
}

/** Avatar carré si la conv compte plus de 2 personnes (si le nombre est inconnu : selon qu'elle est un groupe) */
export const isCrowd = (sizes: Record<string, number>, c: { id: string; is_group: boolean }) =>
  sizes[c.id] !== undefined ? sizes[c.id] > 2 : c.is_group
