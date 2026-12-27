import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { dbWrite, flushWrites } from './offlineDb'
import { readCache, writeCache } from './network'

/**
 * Rappel d'un événement (event-reminders.sql) : chacun règle le sien, les autres ne reçoivent rien.
 * Minutes avant le début, 0 = à l'heure de l'événement ; null = pas de rappel. Le serveur envoie la notification.
 */
export type Remind = number[] | null
export const REMIND_UNITS: { one: string; many: string; min: number }[] = [
  { one: 'minute', many: 'minutes', min: 1 }, { one: 'heure', many: 'heures', min: 60 }, { one: 'jour', many: 'jours', min: 1440 },
]
const MAX = 525600  // un an, comme en base
/** À l'allumage : à l'heure de l'événement + 1 jour avant */
export const DEFAULT_REMIND = [0, 1440]

export const toMinutes = (n: number, unit: number) => Math.min(MAX, Math.max(1, Math.round(n)) * REMIND_UNITS[unit].min)
/** 1440 → 1 jour, 120 → 2 heures, 90 → 90 minutes */
export function fromMinutes(m: number) {
  const unit = m % 1440 === 0 ? 2 : m % 60 === 0 ? 1 : 0
  return { n: m / REMIND_UNITS[unit].min, unit }
}
/** « À l'heure de l'événement et 1 jour avant » ; sans heure fixe, le rappel est à 9 h */
export function remindLabel(r: Remind, timed: boolean) {
  if (!r?.length) return 'Aucun'
  const t = [...r].sort((a, b) => a - b).map((m) => {
    if (!m) return timed ? "à l'heure de l'événement" : 'le jour même à 9h'
    const { n, unit } = fromMinutes(m)
    return `${n} ${n > 1 ? REMIND_UNITS[unit].many : REMIND_UNITS[unit].one} avant`
  }).join(' et ')
  return t[0].toUpperCase() + t.slice(1)
}

const key = (id: string) => `event-reminder:${id}`
export async function saveReminder(event_id: string, me: string, remind: Remind) {
  const r = remind?.length
    ? await dbWrite({ table: 'event_reminders', op: 'upsert', values: { event_id, user_id: me, remind }, onConflict: 'event_id,user_id' })
    : await dbWrite({ table: 'event_reminders', op: 'delete', match: { event_id, user_id: me } })
  if (!r.error) writeCache(key(event_id), remind?.length ? remind : null)
  return r.error
}
export function useReminder(id: string, me: string) {
  const [remind, setRemind] = useState<Remind>(() => readCache<Remind>(key(id), null))
  useEffect(() => {
    let live = true
    flushWrites().then(() => supabase.from('event_reminders').select('remind').eq('event_id', id).eq('user_id', me).maybeSingle())
      .then(({ data, error }) => {
        if (error || !live) return
        const r = (data as { remind: number[] } | null)?.remind ?? null
        setRemind(r); writeCache(key(id), r)
      }, () => {})
    return () => { live = false }
  }, [id, me])
  return [remind, setRemind] as const
}
