/**
 * « En train d'écrire… » : simple signal en direct (Supabase Realtime broadcast), rien n'est enregistré.
 * Le signal ne contient que mon id ; il est répété toutes les 2,5 s tant que j'écris et expire au bout de 5 s.
 * Réglage « Montrer quand j'écris » (Paramètres > Appli) : coupé = je n'envoie rien (je vois toujours les autres).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import type { RealtimeChannel } from '@supabase/supabase-js'

const PREF = 'typing-share'
export const shareTyping = () => { try { return localStorage.getItem(PREF) !== '0' } catch { return true } }
export const setShareTyping = (on: boolean) => { try { localStorage.setItem(PREF, on ? '1' : '0') } catch { /* rien */ } }

const EVERY = 2500, TTL = 5000

/** Qui écrit dans cette conv (sauf moi), et ping() à appeler à chaque frappe / stop() à l'envoi */
export function useTyping(convId: string, me: string) {
  const [typers, setTypers] = useState<string[]>([])
  const until = useRef(new Map<string, number>())
  const ch = useRef<RealtimeChannel | null>(null)
  const last = useRef(0)

  useEffect(() => {
    // Le même nom de canal doit être partagé par tous les membres (broadcast) : pas de liveChannel ici.
    // Un canal du même nom resté ouvert (page rouverte) est fermé avant, sinon .on() sur un canal déjà abonné plante.
    const name = `typing-${convId}`
    for (const c of supabase.getChannels()) if (c.topic === `realtime:${name}`) supabase.removeChannel(c)
    const refresh = () => {
      const now = Date.now()
      for (const [u, t] of until.current) if (t < now) until.current.delete(u)
      setTypers((prev) => { const next = [...until.current.keys()]; return prev.length === next.length && prev.every((u, i) => u === next[i]) ? prev : next })
    }
    const c = supabase.channel(name, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const u = (payload as { u?: string; stop?: boolean })?.u
        if (!u || u === me) return
        if ((payload as { stop?: boolean }).stop) until.current.delete(u); else until.current.set(u, Date.now() + TTL)
        refresh()
      })
      .subscribe()
    ch.current = c
    const t = window.setInterval(refresh, 1000)
    return () => { window.clearInterval(t); ch.current = null; until.current.clear(); setTypers([]); supabase.removeChannel(c) }
  }, [convId, me])

  const ping = useCallback(() => {
    if (!shareTyping() || !ch.current || Date.now() - last.current < EVERY) return
    last.current = Date.now()
    ch.current.send({ type: 'broadcast', event: 'typing', payload: { u: me } }).catch(() => {})
  }, [me])
  const stop = useCallback(() => {
    if (!last.current || !ch.current) return
    last.current = 0
    ch.current.send({ type: 'broadcast', event: 'typing', payload: { u: me, stop: true } }).catch(() => {})
  }, [me])
  return { typers, ping, stop }
}

/** « Tibo écrit… », « Tibo et Léa écrivent… », « 3 personnes écrivent… » */
export function typingLabel(names: string[]) {
  if (!names.length) return ''
  if (names.length === 1) return `${names[0]} écrit…`
  if (names.length === 2) return `${names[0]} et ${names[1]} écrivent…`
  return `${names.length} personnes écrivent…`
}
