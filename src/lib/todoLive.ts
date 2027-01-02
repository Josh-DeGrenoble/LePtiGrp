/** Contenu actuel d'un pense-bête rappelé dans le chat : la carte « reste à prendre » suit la liste en direct.
 *  Un seul chargement et un seul canal par pense-bête, même s'il est rappelé plusieurs fois dans la conversation. */
import { useCallback, useSyncExternalStore } from 'react'
import type { TodoRef } from './crypto/core'
import { supabase, liveChannel, onResubscribe, type List, type ListItem } from './supabase'
import { flushWrites } from './offlineDb'
import { readCache, writeCache } from './network'
import { todoOf, todoText } from './todo'

/** `todo` null = plus rien à prendre ; `gone` = pense-bête supprimé, ou plus partagé avec moi */
export type LiveTodo = { at: number; todo: TodoRef | null; gone?: boolean }
type Entry = { state: LiveTodo | null; fresh: boolean; subs: Set<() => void>; stop?: () => void }

const entries = new Map<string, Entry>()
const cacheKey = (id: string) => `todo-live:${id}`

function entryOf(id: string) {
  let e = entries.get(id)
  if (!e) entries.set(id, e = { state: readCache<LiveTodo | null>(cacheKey(id), null), fresh: false, subs: new Set() })
  return e
}

function start(id: string, e: Entry) {
  let t = 0, seq = 0, stopped = false
  let itemIds = new Set<number>()
  const load = async () => {
    const mine = ++seq
    await flushWrites()  // mes coches faites hors ligne partent d'abord
    const { data, error } = await supabase.from('lists').select('*, list_items(*, list_claims(*))').eq('id', id).maybeSingle()
    // réseau coupé, ou chargement plus récent en route : on garde ce qui est affiché
    if (error || stopped || mine !== seq) return
    const items = ((data as { list_items?: ListItem[] } | null)?.list_items ?? [])
    itemIds = new Set(items.map((i) => i.id))
    e.state = { at: Date.now(), todo: data ? todoOf(data as List, items) : null, ...(data ? {} : { gone: true }) }
    e.fresh = true
    writeCache(cacheKey(id), e.state)
    e.subs.forEach((f) => f())
  }
  const soon = () => { clearTimeout(t); t = window.setTimeout(load, 300) }  // une rafale de coches = un rechargement
  // Une suppression n'arrive qu'avec la clé de la ligne (pas list_id) : tri ici, sur les éléments connus
  const ifMine = (k: 'id' | 'item_id') => (p: { new: object; old: object }) => {
    const row = { ...p.old, ...p.new } as Record<string, unknown>
    if (itemIds.has(row[k] as number)) soon()
  }
  const ch = liveChannel(`todo-${id}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'list_items', filter: `list_id=eq.${id}` }, soon)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'list_items', filter: `list_id=eq.${id}` }, soon)
    .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'list_items' }, ifMine('id'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'list_claims' }, ifMine('item_id'))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'lists', filter: `id=eq.${id}` }, soon)
    .subscribe(onResubscribe(soon))
  const onVisible = () => { if (document.visibilityState === 'visible') soon() }
  window.addEventListener('online', soon)
  document.addEventListener('visibilitychange', onVisible)
  load()
  return () => {
    stopped = true; clearTimeout(t); supabase.removeChannel(ch)
    window.removeEventListener('online', soon)
    document.removeEventListener('visibilitychange', onVisible)
  }
}

export function subscribe(id: string, fn: () => void) {
  const e = entryOf(id)
  e.subs.add(fn)
  e.stop ??= start(id, e)
  return () => {
    e.subs.delete(fn)
    if (!e.subs.size) { e.stop?.(); e.stop = undefined; e.fresh = false }
  }
}

/** État gardé sur le téléphone plus vieux que le message : la liste du message est plus à jour, on attend le chargement */
export const current = (id: string, sentAt: string) => {
  const e = entryOf(id)
  return e.state && (e.fresh || e.state.at > Date.parse(sentAt)) ? e.state : null
}

/** null = pas encore chargé (ou hors ligne) : afficher la liste figée dans le message */
export function useLiveTodo(id: string, sentAt: string) {
  return useSyncExternalStore(useCallback((fn) => subscribe(id, fn), [id]), () => current(id, sentAt))
}

/** Message de rappel avec son texte à jour (copier, écouter, répondre) ; les autres messages ne changent pas */
export function withLiveTodo<T extends { text: string; todo?: TodoRef }>(plain: T, sentAt: string): T {
  const live = plain.todo && current(plain.todo.l, sentAt)
  if (!plain.todo || !live || live.gone) return plain
  return { ...plain, text: live.todo ? todoText(live.todo) : `📝 ${plain.todo.n} : plus rien à prendre` }
}
