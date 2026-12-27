import { useCallback, useEffect, useState } from 'react'
import { supabase, type CalEvent } from './supabase'
import { readCache, useOnResume, writeCache } from './network'
import { useMe } from './auth'

/** Anniversaires (supabase/birthdays.sql) : le mien, et ceux des amis qui ont coché « Visible par mes amis » */
export type Birthday = { day: number; month: number; year: number | null; visible: boolean }
type Row = Birthday & { user_id: string; profiles: { display_name: string } | null }
/** Anniversaire (le mien ou celui d'un ami), sous la forme d'un événement annuel du calendrier (jamais enregistré, non modifiable) */
export type BirthdayEvent = CalEvent & { birthday: true; friend_id: string; year: number | null; event_replies: { user_id: string; going: boolean }[]; event_files?: { id: string }[] }

export const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
/** Nombre de jours du mois (29 en février si l'année n'est pas donnée) */
export const daysIn = (month: number, year?: number | null) => new Date(year ?? 2000, month, 0).getDate()

const deVowel = (name: string) => /^[aeiouyàâäéèêëîïôöùûüh]/i.test(name.trim()) ? `d'${name}` : `de ${name}`
export function birthdayEvent(r: Row, me?: string): BirthdayEvent {
  const p = (n: number) => String(n).padStart(2, '0')
  return {
    id: `birthday-${r.user_id}`, owner_id: r.user_id, friend_id: r.user_id, conversation_id: null, participants: [], created_at: '',
    title: r.user_id === me ? 'Mon anniversaire' : `Anniv ${deVowel(r.profiles?.display_name ?? 'un ami')}`,
    // sans année : 2000 (bissextile, le 29 février existe)
    day: `${r.year ?? 2000}-${p(r.month)}-${p(r.day)}`, at_time: null, place: null, repeat: 'year', repeat_until: null,
    birthday: true, year: r.year, event_replies: [],
  }
}
/** Âge fêté ce jour-là (AAAA-MM-JJ), si l'année est connue */
export const ageOn = (e: Pick<BirthdayEvent, 'year'>, on: string) => {
  const n = e.year ? Number(on.slice(0, 4)) - e.year : 0
  return n > 0 ? n : null
}

const CACHE = 'birthdays'
/** Mon anniversaire et ceux de mes amis, prêts pour le calendrier (vide tant que birthdays.sql n'est pas lancé) */
export function useBirthdays(): BirthdayEvent[] {
  const me = useMe()
  const [rows, setRows] = useState<Row[]>(() => readCache<Row[]>(CACHE, []))
  const load = useCallback(() => {
    supabase.from('birthdays').select('user_id, day, month, year, visible, profiles(display_name)').then(({ data }) => {
      if (data) { setRows(data as unknown as Row[]); writeCache(CACHE, data) }
    })
  }, [])
  useEffect(load, [load])
  useOnResume(load)
  return rows.map((r) => birthdayEvent(r, me))
}

/** Mon anniversaire (profil) : null = pas renseigné */
export async function loadMyBirthday(uid: string): Promise<Birthday | null> {
  const { data, error } = await supabase.from('birthdays').select('day, month, year, visible').eq('user_id', uid).maybeSingle()
  if (error) throw error
  return data as Birthday | null
}
export async function saveMyBirthday(uid: string, b: Birthday | null) {
  const { error } = b ? await supabase.from('birthdays').upsert({ user_id: uid, ...b }) : await supabase.from('birthdays').delete().eq('user_id', uid)
  if (error) throw error
}
