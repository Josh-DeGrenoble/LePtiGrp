import { supabase, type ConvSummary } from './supabase'
import { readCache, writeCache } from './network'
import { clearReadConvs } from './push'
import { setBadge } from './badge'
import { partIndex } from './longText'
import { unreadAnnouncements } from './announcements'

/** Mes conversations (liste, menus de partage) : dernière version en cache, puis rechargée */
export const cachedConversations = () => readCache<ConvSummary[]>('convs', [])

export async function fetchConversations(): Promise<ConvSummary[] | null> {
  const { data, error } = await supabase.rpc('my_conversations')
  if (error || !data) return null
  // message séparé en morceaux : un seul message non lu
  const list = (data as ConvSummary[]).map((c) => { const i = partIndex(c.last_client_id); return i > 1 && c.unread > 1 ? { ...c, unread: Math.max(1, c.unread - i + 1) } : c })
  writeCache('convs', list)
  clearReadConvs(list.filter((c) => !c.unread).map((c) => c.id))
  updateBadge(list)
  return list
}

/** Conv lue à l'instant : la pastille de l'icône ne compte plus que les autres (la liste se recharge plus tard) */
export function readConvBadge(id: string) {
  const list = cachedConversations().map((c) => (c.id === id ? { ...c, unread: 0 } : c))
  writeCache('convs', list)
  updateBadge(list)
}

/** Pastille de l'icône : messages non lus + annonces non lues */
export const updateBadge = (list = cachedConversations()) => setBadge(list.reduce((n, c) => n + c.unread, unreadAnnouncements()))
