import { supabase, type Profile, type Tag } from './supabase'
import { readCache, writeCache } from './network'
import { notify } from '../components/Dialog'

/** Cercle d'amis. `mine` : j'en suis membre (l'admin de l'appli reçoit aussi les autres) ; `member_ids` : seulement moi et mes amis */
export type Circle = { id: string; token: string; name: string; active: boolean; created_at: string; members: number; color: string; mine: boolean; member_ids: string[] }
/** `tags` : mes cercles dont cet ami fait partie, affichés en couleur */
export type FriendWithTags = Profile & { tags: Tag[] }
type Friends = { friends: FriendWithTags[]; tags: Tag[]; circles: Circle[] }

export async function listCircles(): Promise<Circle[]> {
  const { data, error } = await supabase.rpc('list_circles')
  if (error) throw error
  // circles.sql pas encore relancé : pas de couleur ni de membres
  return ((data ?? []) as Circle[]).map((c) => ({ ...c, color: c.color ?? TAG_COLORS[0], mine: c.mine ?? false, member_ids: c.member_ids ?? [] }))
}

/** Pose sur chaque ami les cercles dont je suis membre, par ordre alphabétique */
export function withCircles(friends: Profile[], circles: Circle[]): Friends {
  const mine = circles.filter((c) => c.mine).sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  const tag = ({ id, name, color }: Circle): Tag => ({ id, name, color })
  return { circles, tags: mine.map(tag), friends: friends.map((f) => ({ ...f, tags: mine.filter((c) => c.member_ids.includes(f.id)).map(tag) })) }
}

/** Mes amis, avec leurs cercles */
export async function loadFriends(): Promise<Friends> {
  const [f, circles] = await Promise.all([
    supabase.from('friendships').select('friend:profiles!friendships_friend_id_fkey(*)'),
    listCircles(),
  ])
  if (f.error) throw f.error
  const friends = ((f.data ?? []) as unknown as { friend: Profile }[]).map((x) => x.friend)
    .sort((a, b) => a.display_name.localeCompare(b.display_name, 'fr'))
  const r = withCircles(friends, circles)
  writeCache('friends', r)
  return r
}

/** Dernière liste connue (affichage instantané avant le rechargement) */
export function cachedFriends(): Friends {
  const c = readCache<Friends>('friends', { friends: [], tags: [], circles: [] })
  // cache d'avant les cercles en couleur : il contient les anciens tags perso, à ne plus montrer
  return c.circles ? c : withCircles(c.friends, [])
}

/** Valeur du filtre « Sans cercle » */
export const NO_CIRCLE = 'none'
/** Filtre de la page Amis : un cercle, ou NO_CIRCLE = dans aucun de mes cercles */
export function matchesCircle(f: { tags: { id: string }[] }, filter: string | null) {
  if (!filter) return true
  return filter === NO_CIRCLE ? f.tags.length === 0 : f.tags.some((t) => t.id === filter)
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
