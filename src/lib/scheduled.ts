import { useCallback, useEffect, useState } from 'react'
import { supabase, type Message } from './supabase'
import { encryptMessage } from './e2ee'
import { onSentEmit, splitMessage, useOnResume } from './network'
import type { ReplyRef } from './crypto/core'

/** Message programmé (scheduled.sql) : chiffré par le téléphone, envoyé par le serveur à l'heure dite */
export type Scheduled = {
  id: number; conversation_id: string; author_id: string; send_at: string; client_id: string
  epoch: number; ciphertext: string; mentions: string[]; mention_all: boolean
  /** toujours null (chiffré) : même forme qu'un message pour le déchiffrement */
  content: null
}

export async function scheduleMessage(p: { conversation_id: string; author_id: string; content: string; mentions: string[]; mention_all: boolean; reply?: ReplyRef }, at: Date) {
  if (!navigator.onLine) throw new Error('Il faut du réseau pour programmer un message.')
  // trop long : un morceau par minute (le serveur date pareil tout ce qu'il envoie d'un coup : l'ordre serait perdu)
  const rows = []
  for (const [k, x] of splitMessage(p).entries()) {
    const enc = await encryptMessage(x)
    rows.push({
      conversation_id: x.conversation_id, author_id: x.author_id, send_at: new Date(at.getTime() + k * 60e3).toISOString(), client_id: x.client_id,
      epoch: enc.epoch, ciphertext: enc.ciphertext, mentions: x.mentions, mention_all: x.mention_all,
    })
  }
  const { error } = await supabase.from('scheduled_messages').insert(rows)
  if (error) throw new Error(/scheduled_messages/.test(error.message) && /exist|schema cache/.test(error.message)
    ? 'Envoi programmé pas encore activé : lance supabase/scheduled.sql dans Supabase.' : error.message)
}

/** Mes messages programmés dans une conv (rechargés au retour de l'appli et chaque minute) */
export function useScheduled(convId: string) {
  const [list, setList] = useState<Scheduled[]>([])
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('scheduled_messages').select('*').eq('conversation_id', convId).order('send_at')
    if (!error) setList(((data ?? []) as Scheduled[]).map((r) => ({ ...r, content: null })))
  }, [convId])
  useEffect(() => {
    load()
    const t = window.setInterval(load, 60e3)
    const on = () => load()
    window.addEventListener('scheduled-changed', on)
    return () => { window.clearInterval(t); window.removeEventListener('scheduled-changed', on) }
  }, [load])
  useOnResume(load)
  return { list, reload: load }
}
export const scheduledChanged = () => window.dispatchEvent(new Event('scheduled-changed'))

export async function cancelScheduled(s: Scheduled) {
  const { error } = await supabase.from('scheduled_messages').delete().eq('id', s.id)
  scheduledChanged()
  if (error) throw error
}

export async function rescheduleMessage(s: Scheduled, at: Date) {
  const { error } = await supabase.from('scheduled_messages').update({ send_at: at.toISOString() }).eq('id', s.id)
  scheduledChanged()
  if (error) throw error
}

/** « Envoyer maintenant » : le message déjà chiffré part tout de suite, puis on retire la programmation */
export async function sendScheduledNow(s: Scheduled) {
  const { data, error } = await supabase.from('messages').upsert({
    conversation_id: s.conversation_id, author_id: s.author_id, client_id: s.client_id, epoch: s.epoch,
    ciphertext: s.ciphertext, content: null, mentions: s.mentions, mention_all: s.mention_all, has_media: false,
  }, { onConflict: 'client_id', ignoreDuplicates: true }).select()
  if (error) throw error
  ;(data as Message[] | null)?.forEach(onSentEmit)
  await supabase.from('scheduled_messages').delete().eq('id', s.id)
  scheduledChanged()
}

/** « ce soir 20:00 », « demain 09:00 », « sam. 14 déc. 18:30 » */
export function whenLabel(iso: string | Date) {
  const d = new Date(iso), now = new Date()
  const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(d) - day(now)) / 86400e3)
  if (diff === 0) return `aujourd'hui ${hm}`
  if (diff === 1) return `demain ${hm}`
  return `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} ${hm}`
}
