import { supabase, type Profile, type Tag } from './supabase'
import { readCache, writeCache } from './network'
import { notify } from '../components/Dialog'

export type FriendWithTags = Profile & { tags: Tag[] }

/** Mes amis + mes tags (privés) posés sur chacun */
export async function loadFriends(): Promise<{ friends: FriendWithTags[]; tags: Tag[] }> {
  const [f, t, ft] = await Promise.all([
    supabase.from('friendships').select('friend:profiles!friendships_friend_id_fkey(*)'),
    supabase.from('tags').select('id,name,color').order('name'),
    supabase.from('friend_tags').select('tag_id,friend_id'),
  ])
  const err = f.error ?? t.error ?? ft.error
  if (err) throw err
  const tags = (t.data ?? []) as Tag[]
  const byId = new Map(tags.map((x) => [x.id, x]))
  const links = (ft.data ?? []) as { tag_id: string; friend_id: string }[]
  const friends = ((f.data ?? []) as unknown as { friend: Profile }[])
    .map(({ friend }) => ({
      ...friend,
      tags: links.filter((l) => l.friend_id === friend.id).map((l) => byId.get(l.tag_id)!).filter(Boolean),
    }))
    .sort((a, b) => a.display_name.localeCompare(b.display_name, 'fr'))
  writeCache('friends', { friends, tags })
  return { friends, tags }
}

/** Dernière liste connue (affichage instantané avant le rechargement) */
export const cachedFriends = () => readCache<{ friends: FriendWithTags[]; tags: Tag[] }>('friends', { friends: [], tags: [] })

/** Cercle d'amis vu comme un tag automatique : ses membres parmi mes amis */
export type CircleTag = { id: string; name: string; memberIds: string[] }
export const cachedCircleTags = () => readCache<CircleTag[]>('circle-tags', [])

/** Membres de chaque cercle dont je fais partie (l'admin de l'appli reçoit aussi les autres : ignorés) */
export async function loadCircleTags(circles: { id: string; name: string }[], me: string): Promise<CircleTag[]> {
  const all = await Promise.all(circles.map(async ({ id, name }) => {
    const { data, error } = await supabase.rpc('circle_people', { circle: id })
    if (error) throw error
    return { id, name, memberIds: (data as { id: string; in_circle: boolean }[]).filter((p) => p.in_circle).map((p) => p.id) }
  }))
  const mine = all.filter((c) => c.memberIds.includes(me)).sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  writeCache('circle-tags', mine)
  return mine
}

/** Valeur du filtre « Sans tag » */
export const NO_TAG = 'none'
/** Filtre de la page Amis : un tag, un cercle, ou NO_TAG = ni tag ni cercle */
export function matchesTag(f: { id: string; tags: { id: string }[] }, circles: CircleTag[], filter: string | null) {
  if (!filter) return true
  const ids = [...f.tags.map((t) => t.id), ...circles.filter((c) => c.memberIds.includes(f.id)).map((c) => c.id)]
  return filter === NO_TAG ? ids.length === 0 : ids.includes(filter)
}

export const TAG_COLORS = ['#2563eb', '#f59e0b', '#10b981', '#ec4899', '#ef4444', '#14b8a6', '#8b5cf6', '#64748b']

export function friendLink(code: string) {
  return `${window.location.origin}/add/${code}`
}

/** Lien d'ami ouvert avant d'avoir un compte : le code est gardé jusqu'à la première connexion */
const PENDING = 'pending-friend'
export function rememberFriendCode(code: string) {
  try { localStorage.setItem(PENDING, code) } catch { /* stockage indisponible */ }
}
export async function addPendingFriend() {
  let code: string | null = null
  try { code = localStorage.getItem(PENDING) } catch { return }
  if (!code) return
  const { data, error } = await supabase.rpc('add_friend_by_code', { code })
  try { localStorage.removeItem(PENDING) } catch { /* rien */ }
  const friend = data as { id: string | null; display_name: string } | null
  if (!error && friend?.id) notify(`${friend.display_name} est maintenant ton ami(e) !`)
}

/** Lien « cercle d'amis » (créé par un admin) : chacun qui l'ouvre devient ami avec tous les autres */
export const circleLink = (token: string) => `${window.location.origin}/cercle/${token}`
const PENDING_CIRCLE = 'pending-circle'
export function rememberCircle(token: string) {
  try { localStorage.setItem(PENDING_CIRCLE, token) } catch { /* stockage indisponible */ }
}
export async function joinCircle(token: string) {
  const { data, error } = await supabase.rpc('join_circle', { circle_token: token })
  if (error) throw error
  return (data as { name: string; new_friends: number }[])[0]
}
export const circleMessage = (r: { name: string; new_friends: number }) =>
  `Tu as rejoint « ${r.name} »${r.new_friends ? ` : ${r.new_friends} ${r.new_friends > 1 ? 'nouveaux amis' : 'nouvel ami'} !` : '. Les prochains à ouvrir le lien seront tes amis.'}`
export async function joinPendingCircle() {
  let token: string | null = null
  try { token = localStorage.getItem(PENDING_CIRCLE) } catch { return }
  if (!token) return
  try { localStorage.removeItem(PENDING_CIRCLE) } catch { /* rien */ }
  try { notify(circleMessage(await joinCircle(token))) } catch { /* lien désactivé ou inconnu */ }
}
