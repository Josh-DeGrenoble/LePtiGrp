import { createClient } from '@supabase/supabase-js'
import { sessionFetch } from './sessionFetch'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isConfigured = Boolean(url && key)
/** Session gardée par supabase-js sur le téléphone (absente = personne de connecté) */
export const SESSION_KEY = `sb-${new URL(url ?? 'http://localhost').hostname.split('.')[0]}-auth-token`
const guard = sessionFetch({ key: key ?? 'missing', signedIn: () => { try { return !!localStorage.getItem(SESSION_KEY) } catch { return false } } })
export const supabase = createClient(url ?? 'http://localhost', key ?? 'missing', { global: { fetch: guard.fetch } })
// Jeton renouvelé : ce qui avait été retenu repart comme au retour du réseau (files d'attente, pages ouvertes).
// setTimeout : jamais d'appel à Supabase dans ce rappel (il bloquerait la connexion).
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') setTimeout(() => { if (guard.takeBlocked()) window.dispatchEvent(new Event('online')) }, 0)
})

export type Profile = {
  id: string; display_name: string; avatar_url: string | null; friend_code: string
  /** Notifs du téléphone pour les outils : réglage par défaut (voir supabase/activity.sql) */
  notify_tools_default?: ToolKey[]
}
/** Outils d'une conversation */
export type ToolKey = 'list' | 'poll' | 'ledger' | 'event' | 'santa'
export type Tag = { id: string; name: string; color: string }
export type Role = 'super_admin' | 'admin' | 'member'

export type ConvSummary = {
  id: string; is_group: boolean; name: string | null; avatar_url: string | null; other_user_id: string | null
  is_favorite: boolean; notify_all: boolean; notify_mentions: boolean; notify_pins: boolean
  last_message_at: string; last_content: string | null; last_author: string | null; unread: number
  last_ciphertext?: string | null; last_epoch?: number | null; last_author_id?: string | null; last_client_id?: string | null
  notify_tools?: ToolKey[] | null; last_kind?: 'msg' | 'activity' | 'member'
  /** dernier message supprimé (deleted-preview.sql) et son type (photo, vidéo, fichier) */
  last_deleted?: boolean; last_media_kind?: 'photo' | 'video' | 'file' | null
  /** nombre de membres (deleted-preview.sql) */
  members?: number
}

export type Conversation = {
  id: string; is_group: boolean; name: string | null; avatar_url: string | null
  /** Les nouveaux membres reçoivent les clés des anciens messages (members.sql) */
  share_history?: boolean
  /** Photos et vidéos effacées après N jours (media-ttl.sql) ; null = gardées */
  media_ttl?: number | null
  everyone_admin: boolean; permissions: Partial<Record<string, 'all' | 'admins' | 'super'>>
}

export type Member = {
  conversation_id: string; user_id: string; role: Role; is_favorite: boolean
  notify_all: boolean; notify_mentions: boolean; notify_pins: boolean; joined_at: string
  /** vide = réglage par défaut du profil */
  notify_tools?: ToolKey[] | null
  /** « Supprimer la conversation » : les messages d'avant ne sont plus montrés */
  hidden_at?: string | null
  /** jusqu'où la personne a lu (date du dernier message vu) : accusés de lecture */
  last_read_at?: string
  profiles?: Profile
}

export type Message = {
  id: number; conversation_id: string; author_id: string | null
  /** En clair seulement pour les anciens messages et les cartes de sondage ; sinon `ciphertext` (voir lib/e2ee) */
  content: string | null; ciphertext?: string | null; epoch?: number | null; has_media?: boolean
  /** photo / vidéo / fichier (snap.sql) ; null = ancien message */
  media_kind?: 'photo' | 'video' | 'file' | null
  /** photo / vidéo envoyée en caché : invisible chez les autres tant qu'ils ne l'ont pas ouverte (snap.sql) */
  snap?: boolean
  /** photo / vidéo effacée par la durée de vie des médias de la conv */
  media_expired_at?: string | null
  mentions: string[]; mention_all: boolean
  pinned_at: string | null; pinned_until: string | null; pinned_by: string | null; created_at: string
  client_id?: string | null; poll_id?: string | null
  /** Message supprimé (deleted.sql) : vidé, affiché « Message supprimé » */
  deleted_at?: string | null; deleted_by?: string | null
  /** 'activity' : modif d'un outil rattaché à la conv, écrite par le serveur, en clair */
  /** 'member' : arrivée / départ / exclusion (members.sql), en clair */
  kind?: 'msg' | 'activity' | 'member'; tool?: ToolKey | null; tool_id?: string | null; tool_name?: string | null
  /** création d'un outil : toujours affichée, quels que soient les réglages (tool-created.sql) */
  tool_new?: boolean
}

export function isPinned(m: Message, now = Date.now()) {
  return !!m.pinned_at && (!m.pinned_until || new Date(m.pinned_until).getTime() > now)
}

// Erreurs fréquentes du serveur (surtout connexion / inscription) en français clair
const FR: [RegExp, string][] = [
  [/already registered|already been registered|user_already_exists/i, 'Un compte existe déjà avec cet email : connecte-toi.'],
  [/invalid format|email address .* is invalid|validate email|email_address_invalid/i, "Cette adresse email n'est pas valide."],
  [/email not confirmed/i, "Valide d'abord le lien reçu par mail (pense aux spams)."],
  // quota de mails de Supabase, commun à toute l'appli : la personne n'y est pour rien
  [/email rate limit|over_email_send_rate_limit/i, "Trop de mails envoyés par l'appli en ce moment, tu n'y es pour rien : réessaie dans une heure ou utilise « Continuer avec Google »."],
  [/rate limit|too many|security purposes|only request this after/i, 'Trop de tentatives : réessaie dans quelques minutes.'],
  [/password should be|weak password|weak_password/i, 'Mot de passe trop faible : 8 caractères minimum.'],
  [/failed to fetch|networkerror|load failed/i, 'Pas de connexion au serveur : vérifie ton réseau.'],
]
export function errMsg(e: unknown) {
  const m = e && typeof e === 'object' && 'message' in e ? String((e as { message: string }).message) : String(e)
  return FR.find(([re]) => re.test(m))?.[1] ?? m
}

/** Partage commun aux outils : pour moi seul, pour une conv, ou libre (participants choisis) */
export type Shared = { id: string; owner_id: string; conversation_id: string | null; participants: string[]; created_at: string }
export type List = Shared & { name: string; categories?: string[]; ledger_id?: string | null }
export type Claim = { item_id: number; user_id: string; qty: number | null }
/** `quantity` = quantité demandée (texte libre, ex. « 3 » ou « 2 kg ») ; `list_claims` = qui en prend combien */
export type QtyKind = 'take' | 'left'
export type ListItem = {
  id: number; list_id: string; content: string; created_at: string; list_claims: Claim[]
  position: number | null; category: string | null
  qty_kind: QtyKind; quantity: string | null; level: number | null  // « à prendre » : quantity ; « restant » : level en %
}
export type Ledger = Shared & { name: string }
/** Événement du calendrier (calendar.sql) : `day` AAAA-MM-JJ (1er jour), `end_day` dernier jour si plusieurs jours, `at_time` HH:MM:SS */
export type Repeat = 'day' | 'week' | 'month' | 'year'
export type CalEvent = Shared & { title: string; day: string; end_day?: string | null; at_time: string | null; place: string | null; repeat?: Repeat | null; repeat_until?: string | null
  /** infos utiles (event-notes.sql) */
  notes?: string | null
  /** chacun ses heures (event-notes.sql) : pas d'heure fixe, chaque « je viens » a ses heures */
  flex?: boolean
  /** événement annuel marqué « Anniversaire » (event-birthday.sql) */
  is_birthday?: boolean }
/** Père Noël secret (santa.sql) : `drawn_at` non nul = tirage fait ; la cible se lit dans santa_pairs (seulement la sienne) */
export type Santa = Shared & { title: string; budget: string | null; exchange_day: string | null; drawn_at: string | null }
export type SantaPlayer = { santa_id: string; user_id: string; wish: string | null }
/** Personne sans l'appli : reçoit sa cible par mail */
export type SantaGuest = { id: string; santa_id: string; name: string }
/** Adresse et état de l'envoi : lisible seulement par l'organisateur (`status` null = pas encore de tirage) */
export type SantaMail = { guest_id: string; email: string; status: 'pending' | 'sent' | 'error' | null; error: string | null }
/** from_time / to_time « HH:MM:SS » (événement flex) ; une seule des deux suffit, null = pas de limite de ce côté */
export type EventReply = { event_id: string; user_id: string; going: boolean; from_time?: string | null; to_time?: string | null }
export type Expense = { id: number; ledger_id: string; label: string; amount: number; paid_by: string; split: string[]; spent_at: string; created_at: string; repeat?: 'week' | 'month' | 'year' | null; repeat_until?: string | null
  /** null = parts égales ; sinon shares = un montant (€) ou un % par personne, dans l'ordre de split */
  split_mode?: 'amount' | 'percent' | null; shares?: number[] | null }
/** Type de réponse (poll_types.sql) : choice = choix à cocher (poll_votes), les autres = une réponse par personne (poll_answers) */
export type PollKind = 'choice' | 'stars' | 'scale' | 'percent' | 'number' | 'text'
/** Façon de voter (poll_vote_modes.sql) : votes simples, note de 1 à 10, ou 0 à 100 % */
export type VoteMode = 'votes' | 'scale' | 'percent'
export type Poll = Shared & { question: string; options: string[]; multiple: boolean; closes_at?: string | null; dates?: string[] | null; kind?: PollKind
  /** vote_mode : choix = on vote directement ainsi ; texte avec vote_after = une fois les réponses clôturées, jusqu'à vote_closes_at.
   *  votes_per_person : votes pour départager les textes ; choix à cocher (multiple) : votes max, 1 = sans limite (voir voteLimit) */
  vote_after?: boolean; vote_mode?: VoteMode; votes_per_person?: number; vote_closes_at?: string | null }
/** `n` : numéro de la réponse (texte avec plusieurs réponses possibles), 0 sinon */
export type Answer = { poll_id: string; user_id: string; n: number; value: number | null; body: string | null; updated_at?: string }
export type Vote = { poll_id: string; user_id: string; option: number }
export type Reminder = { id: number; conversation_id: string | null; message: string; remind_at: string; sent_at: string | null }

/**
 * Canal temps réel à nom unique. supabase.channel(nom) renvoie le canal existant s'il porte le même nom :
 * un effet relancé (ou deux composants sur le même élément) retombait sur l'ancien canal, déjà abonné et pas
 * encore retiré (removeChannel est asynchrone), et `.on()` plantait (« cannot add postgres_changes callbacks after subscribe »).
 */
let chanSeq = 0
export function liveChannel(name: string) {
  const ch = supabase.channel(`${name}:${++chanSeq}`)
  // Abonnement seulement une fois la session prête : parti sans compte, le serveur le refuse (« invalid column for filter »)
  // et l'écran ne se met plus à jour en direct. Canal retiré entre-temps : on ne s'abonne pas.
  const subscribe = ch.subscribe.bind(ch), unsubscribe = ch.unsubscribe.bind(ch)
  let gone = false
  ch.subscribe = (cb, timeout) => {
    void sessionReady().then(() => supabase.realtime.setAuth()).then(() => { if (!gone) subscribe(cb, timeout) })
    return ch
  }
  ch.unsubscribe = (timeout) => { gone = true; return unsubscribe(timeout) }
  return ch
}

/** Attend un jeton valable (tout de suite s'il l'est déjà) */
async function sessionReady() {
  if ((await supabase.auth.getSession()).data.session) return
  await new Promise<void>((resolve) => {
    const { data } = supabase.auth.onAuthStateChange((_, s) => { if (s) setTimeout(() => { data.subscription.unsubscribe(); resolve() }, 0) })
  })
}

/** Rappel de subscribe() : `fn` à chaque réabonnement après une coupure du direct, pour rattraper ce qui a été manqué
 *  (pas au 1er, l'écran vient de charger, sauf s'il a tardé) */
export function onResubscribe(fn: () => void) {
  let quietUntil = Date.now() + 2000
  return (status: string) => { if (status === 'SUBSCRIBED') { if (Date.now() > quietUntil) fn(); quietUntil = 0 } }
}
