/**
 * « En train d'écrire… » : simple signal en direct (Supabase Realtime broadcast), rien n'est enregistré.
 * Le signal ne contient que mon id ; il est répété toutes les 2,5 s tant que j'écris et expire au bout de 5 s.
 * Vu dans le chat (au-dessus du champ) et dans la liste des conversations de l'accueil.
 *
 * Un seul canal par conversation (`typing-<conv>`), partagé entre le chat et l'accueil (compteur d'abonnés) :
 * le nom doit être le même chez tous les membres, donc pas de liveChannel, et jamais deux supabase.channel()
 * du même nom (le 2e renverrait le 1er, déjà abonné, et .on() planterait).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import type { RealtimeChannel } from '@supabase/supabase-js'

const EVERY = 2500, TTL = 5000
const HOME_MAX = 20   // l'accueil n'écoute que les 20 premières convs

type Room = { ch: RealtimeChannel; users: number; until: Map<string, number>; names: Map<string, string>; listeners: Set<() => void>; last: number }
const rooms = new Map<string, Room>()

function join(conv: string, me: string, onChange: () => void): () => void {
  let r = rooms.get(conv)
  if (!r) {
    const room: Room = { ch: null as unknown as RealtimeChannel, users: 0, until: new Map(), names: new Map(), listeners: new Set(), last: 0 }
    room.ch = supabase.channel(`typing-${conv}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'typing' }, ({ payload }) => {
        const p = payload as { u?: string; n?: string; stop?: boolean }
        if (!p?.u || p.u === me) return
        if (typeof p.n === 'string') room.names.set(p.u, p.n.slice(0, 40))
        if (p.stop) room.until.delete(p.u); else room.until.set(p.u, Date.now() + TTL)
        room.listeners.forEach((l) => l())
      })
      .subscribe()
    rooms.set(conv, room)
    r = room
  }
  r.users++
  r.listeners.add(onChange)
  const room = r
  return () => {
    room.listeners.delete(onChange)
    if (--room.users > 0) return
    rooms.delete(conv)
    supabase.removeChannel(room.ch)
  }
}

const whoTypes = (conv: string) => {
  const r = rooms.get(conv)
  if (!r) return []
  const now = Date.now()
  for (const [u, t] of r.until) if (t < now) r.until.delete(u)
  return [...r.until.keys()]
}
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** Qui écrit dans ces convs (sauf moi) : { conv: [ids] } ; rafraîchi chaque seconde (expirations) */
function useRooms(convs: string[], me: string) {
  const key = convs.join(',')
  const [state, setState] = useState<Record<string, string[]>>({})
  useEffect(() => {
    const ids = key ? key.split(',') : []
    const refresh = () => setState((prev) => {
      let changed = false
      const next: Record<string, string[]> = {}
      for (const c of ids) { const w = whoTypes(c); if (w.length) next[c] = w; if (!same(prev[c] ?? [], w)) changed = true }
      if (Object.keys(prev).some((c) => !ids.includes(c))) changed = true
      return changed ? next : prev
    })
    const leaves = ids.map((c) => join(c, me, refresh))
    const t = window.setInterval(refresh, 1000)
    return () => { window.clearInterval(t); leaves.forEach((l) => l()); setState({}) }
  }, [key, me])
  return state
}

/** Chat : qui écrit, et ping() à chaque frappe / stop() à l'envoi ou champ vidé */
export function useTyping(convId: string, me: string, myName = '') {
  const convs = useMemo(() => [convId], [convId])
  const typers = useRooms(convs, me)[convId] ?? []
  const ping = useCallback(() => {
    const r = rooms.get(convId)
    if (!r || Date.now() - r.last < EVERY) return
    r.last = Date.now()
    r.ch.send({ type: 'broadcast', event: 'typing', payload: { u: me, n: myName.split(' ')[0] } }).catch(() => {})
  }, [convId, me, myName])
  const stop = useCallback(() => {
    const r = rooms.get(convId)
    if (!r || !r.last) return
    r.last = 0
    r.ch.send({ type: 'broadcast', event: 'typing', payload: { u: me, stop: true } }).catch(() => {})
  }, [convId, me])
  return { typers, ping, stop }
}

/** Accueil : { conv: [ids qui écrivent] } pour les premières convs de la liste */
export function useTypingIn(convIds: string[], me: string) {
  const ids = useMemo(() => convIds.slice(0, HOME_MAX), [convIds.slice(0, HOME_MAX).join(',')])  // eslint-disable-line react-hooks/exhaustive-deps
  return useRooms(ids, me)
}

/** Prénom envoyé avec le signal (accueil : pas la liste des membres sous la main) */
export const typerName = (conv: string, u: string) => rooms.get(conv)?.names.get(u)

/** « Tibo écrit… », « Tibo et Léa écrivent… », « 3 personnes écrivent… » */
export function typingLabel(names: string[]) {
  if (!names.length) return ''
  if (names.length === 1) return `${names[0]} écrit…`
  if (names.length === 2) return `${names[0]} et ${names[1]} écrivent…`
  return `${names.length} personnes écrivent…`
}
