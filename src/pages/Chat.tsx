import { KeyChangeBar } from '../components/SafetyCode'
import { HeaderMenu } from '../components/HeaderMenu'
import { linkify } from '../lib/linkify'
import { PollCard } from '../components/PollCard'
import { BackButton } from '../components/BackButton'
import { DEFAULT_SHOW } from '../components/NotifToggles'
import { ask, notify } from '../components/Dialog'
import { clearNotifs } from '../lib/push'
import { useBackClose } from '../lib/backClose'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { supabase, errMsg, isPinned, type Member, type Message, liveChannel } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { queueMessage, readCache, writeCache, useOnResume, usePending, dropPending, retryPending, onSent, type Pending } from '../lib/network'
import { useConversation } from '../lib/conversation'
import { eventLabel, hhmm, remaining, deletedLabel } from '../lib/format'
import { Screen } from '../components/Layout'
import { Avatar, colorOf } from '../components/Avatar'
import { IconCheck, IconClose, IconFilter, IconPin, IconPoll, IconBell, IconSend, IconCamera, IconImage, IconTrash, IconMore, IconClock, IconSmilePlus, IconReply, IconChat, IconArrowDown, IconClip, IconPlay } from '../components/Icons'
import { ToolIcon } from '../components/ToolIcon'
import { Sheet } from '../components/Sheet'
import { MessageMenu } from '../components/MessageMenu'
import { ScheduleSheet } from '../components/ScheduleSheet'
import { scheduleMessage, useScheduled, cancelScheduled, rescheduleMessage, sendScheduledNow, whenLabel, type Scheduled } from '../lib/scheduled'
import { EmojiPicker } from '../components/EmojiPicker'
import { useLongPress, swallowNextClick } from '../components/useLongPress'
import { Photo, Lightbox } from '../components/Photo'
import { PhotoEditor } from '../components/PhotoEditor'
import { downloadPhoto, downloadPhotosZip, saveChatFile, uploadPhoto, uploadVideo, uploadChatFile, orientedPhoto, isVideoFile, type PhotoRef } from '../lib/media'
import { isHiddenSnap, loadSeen, useSnapVersion } from '../lib/snaps'
import { SnapViewer, type Snap } from '../components/SnapViewer'
import { FileCard } from '../components/FileCard'
import { AttachSheet, type Attach } from '../components/AttachSheet'
import { useDecrypted, decryptRows, shareHistory, type Plain, type ReplyRef } from '../lib/e2ee'
import { EmptyState } from '../components/EmptyState'
import { pollEmojiOf, usePollEmoji, withPollEmoji } from '../lib/polls'

/** Critères combinables : des types (épinglés, sondages, activité des outils) OU entre eux, ET des auteurs (OU entre eux) */
type Kind = 'pinned' | 'polls' | 'photos' | 'files' | 'activity'
type Filter = { kinds: Kind[]; authors: string[] }
const NO_FILTER: Filter = { kinds: [], authors: [] }
const flip = <T,>(xs: T[], x: T) => xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]
/** Réactions proposées à l'appui court sur un message */
const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🎉']
type Reaction = { message_id: number; user_id: string; emoji: string }
const TOOL_PATH = { list: 'notes', ledger: 'accounts', poll: 'polls', event: 'calendar', santa: 'santa' } as const
const TOOL_KIND = TOOL_PATH
/** Messages dessinés d'un coup (puis +PAGE en remontant) ; messages demandés au serveur par paquet */
const PAGE = 50
const FETCH = 100

export default function Chat() {
  const { id = '' } = useParams()
  const backTo = (useLocation().state as { from?: string } | null)?.from ?? '/'
  const me = useMe()
  const { profile } = useAuth()
  const nav = useNavigate()
  const c = useConversation(id, me)
  const [seenSheet, setSeenSheet] = useState<Member[] | null>(null)
  const [reactsFor, setReactsFor] = useState<number | null>(null)
  const [reactTab, setReactTab] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>(() => readCache<Message[]>(`msgs:${id}`, []))
  const pending = usePending(id)
  // Filtre multicritère ; `since` = moment où il a été activé (pour compter les nouveaux messages qu'il masque)
  const [filter, setFilterRaw] = useState<Filter>(NO_FILTER)
  const [since, setSince] = useState(0)
  const active = filter.kinds.length + filter.authors.length > 0
  const setFilter = (f: Filter) => {
    const on = f.kinds.length + f.authors.length > 0
    if (on && !active) setSince(Date.now())
    setFilterRaw(f)
  }
  const [filterOpen, setFilterOpen] = useState(false)
  const [selected, setSelected] = useState<Message | null>(null)
  const [selGroup, setSelGroup] = useState<Message[] | null>(null)  // grille de photos touchée (Tout télécharger)
  // appui court : réagir avec un smiley ou épingler
  const [quick, setQuick] = useState<Message | null>(null)
  const [emojiFor, setEmojiFor] = useState<Message | null>(null)  // sélecteur de tous les smileys
  const [reactions, setReactions] = useState<Reaction[]>([])
  useBackClose(!!quick, () => setQuick(null))
  const bubbleTap = useRef<{ x: number; y: number; t: number } | null>(null)
  // rangée ouverte : un toucher ailleurs (hors bulles et rangée) la ferme
  useEffect(() => {
    if (!quick) return
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.quick-bar, .bubble')) setQuick(null) }
    document.addEventListener('pointerdown', close, true)
    return () => document.removeEventListener('pointerdown', close, true)
  }, [quick])
  const [viewPhoto, setViewPhoto] = useState<PhotoRef | null>(null)
  // photos / vidéos des autres pas encore ouvertes : cachées (vignette « à voir ») jusqu'à leur ouverture
  const [snaps, setSnaps] = useState<Snap[] | null>(null)
  useSnapVersion()
  useEffect(() => { loadSeen(id) }, [id])
  useOnResume(useCallback(() => { loadSeen(id) }, [id]))
  const [minute, tick] = useState(0)
  const bottom = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  // Seuls les PAGE derniers messages sont dessinés ; on en ajoute en remontant (et on en charge d'autres du serveur)
  const [limit, setLimit] = useState(PAGE)
  const [hasMore, setHasMore] = useState(true)
  // Déchiffrés d'abord : ceux à l'écran ; les autres juste après, sans bloquer l'ouverture
  const winRows = useMemo(() => messages.slice(-(limit + 20)), [messages, limit])
  const plainOf = useDecrypted(winRows)
  useEffect(() => {
    if (messages.length <= winRows.length) return
    let alive = true
    const t = window.setTimeout(() => { decryptRows(messages).then(() => { if (alive) tick((x) => x + 1) }).catch(() => {}) }, 400)
    return () => { alive = false; clearTimeout(t) }
  }, [messages, winRows])
  const [loaded, setLoaded] = useState(() => messages.length > 0)
  // réponse en cours (glisser un message vers la droite)
  const [reply, setReply] = useState<ReplyRef | null>(null)
  useEffect(() => setReply(null), [id])
  // groupe avec historique partagé : je donne aux nouveaux les clés que j'ai (rien à faire sinon)
  const shareOn = !!c.conv?.share_history
  useEffect(() => { if (shareOn) shareHistory(id) }, [id, shareOn, c.members.length])
  // conv ouverte : ses notifs n'ont plus lieu d'être
  useEffect(() => {
    const clear = () => { if (document.visibilityState === 'visible') clearNotifs(`/c/${id}`) }
    clear()
    document.addEventListener('visibilitychange', clear)
    return () => document.removeEventListener('visibilitychange', clear)
  }, [id])
  // Bas du fil : on suit les nouveaux messages seulement si on y est ; sinon bouton ↓ avec le nombre de nouveaux
  const names = useMemo(() => new Map(c.members.map((m) => [m.user_id, m.profiles?.display_name ?? '?'])), [c.members])
  const [atBottom, setAtBottom] = useState(true)
  const atBottomRef = useRef(true)
  const seen = useRef(new Set<number>())
  const msgsRef = useRef(messages); msgsRef.current = messages
  const markSeen = () => { seen.current = new Set(msgsRef.current.map((m) => m.id)) }
  useEffect(() => {
    const el = bottom.current?.closest('.content') as HTMLElement | null
    if (!el) return
    const on = () => {
      const b = el.scrollHeight - el.scrollTop - el.clientHeight < 150
      atBottomRef.current = b; setAtBottom(b)
      if (b) markSeen()
    }
    el.addEventListener('scroll', on, { passive: true })
    // zone qui rétrécit (clavier, citation de réponse) ou contenu qui grandit (photo chargée) : on reste en bas si on y était
    const ro = new ResizeObserver(() => { if (atBottomRef.current) bottom.current?.scrollIntoView({ block: 'end' }) })
    ro.observe(el); if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => { el.removeEventListener('scroll', on); ro.disconnect() }
  }, [])
  const toBottom = () => bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })

  // Lu jusqu'à la date (serveur) du dernier message affiché : sert au compteur de non-lus ET aux « vus » des autres.
  // Seulement appli au premier plan, et jamais en arrière (autre appareil plus avancé).
  const readUpTo = useRef(0)
  const myReadRef = useRef<string | undefined>(undefined)
  useEffect(() => { readUpTo.current = 0 }, [id])
  const markRead = useCallback((at?: string) => {
    if (document.visibilityState !== 'visible') return
    const last = at ?? msgsRef.current[msgsRef.current.length - 1]?.created_at
    if (!last) return
    // notifs de la conv effacées, et celles de ces messages arrivées en retard (veille) ne s'afficheront pas
    clearNotifs(`/c/${id}`, last)
    const t = Date.parse(last)
    if (t <= readUpTo.current || t <= Date.parse(myReadRef.current ?? '')) return
    readUpTo.current = t
    supabase.from('members').update({ last_read_at: last }).eq('conversation_id', id).eq('user_id', me).then()
  }, [id, me])
  useEffect(() => {
    const on = () => markRead()
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [markRead])

  // Chargement (et rechargement au retour du réseau, pour rattraper les messages manqués)
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('messages').select('*').eq('conversation_id', id)
      .order('created_at', { ascending: false }).limit(FETCH)
    if (error) return
    const ms = (data as Message[]).reverse()
    // les plus anciens déjà chargés (en remontant) sont gardés
    setMessages((prev) => {
      if (ms.length < FETCH) return ms
      const from = ms[0].created_at
      return [...prev.filter((m) => m.created_at < from), ...ms]
    })
    setHasMore((h) => ms.length < FETCH ? false : h)
    writeCache(`msgs:${id}`, ms.slice(-100)); setLoaded(true)
    markRead(ms[ms.length - 1]?.created_at)
  }, [id, markRead])
  // Plus anciens : FETCH messages d'avant le plus ancien chargé
  const keepScroll = () => {
    const el = bottom.current?.closest('.content') as HTMLElement | null
    if (el) scrollAnchor.current = { h: el.scrollHeight, top: el.scrollTop }
  }
  const jumpRef = useRef<(key: string) => void>(() => {})
  const jumpStable = useCallback((key: string) => jumpRef.current(key), [])
  const fetchingOlder = useRef(false)
  const loadOlder = useCallback(async () => {
    const oldest = msgsRef.current[0]?.created_at
    if (fetchingOlder.current || !oldest) return
    fetchingOlder.current = true
    try {
      const { data, error } = await supabase.from('messages').select('*').eq('conversation_id', id)
        .lt('created_at', oldest).order('created_at', { ascending: false }).limit(FETCH)
      if (error) return
      const ms = (data as Message[]).reverse()
      if (ms.length < FETCH) setHasMore(false)
      if (ms.length) { keepScroll(); setMessages((prev) => [...ms.filter((m) => !prev.some((x) => x.id === m.id)), ...prev]) }
    } finally { fetchingOlder.current = false }
  }, [id])  // eslint-disable-line react-hooks/exhaustive-deps
  useOnResume(load)
  const loadReactions = useCallback(async () => {
    const { data, error } = await supabase.from('message_reactions').select('message_id, user_id, emoji, messages!inner(conversation_id)').eq('messages.conversation_id', id)
    if (!error && data) setReactions((data as unknown as Reaction[]).map(({ message_id, user_id, emoji }) => ({ message_id, user_id, emoji })))
  }, [id])
  useEffect(() => {
    loadReactions()
    let t = 0
    const soon = () => { clearTimeout(t); t = window.setTimeout(loadReactions, 250) }
    const ch = liveChannel(`reacts-${id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, soon).subscribe()
    return () => { clearTimeout(t); supabase.removeChannel(ch) }
  }, [id, loadReactions])
  useOnResume(loadReactions)
  // même smiley = on retire sa réaction ; autre smiley = on la remplace
  const react = async (m: Message, emoji: string) => {
    setQuick(null)
    const mine = reactions.find((r) => r.message_id === m.id && r.user_id === me)
    const off = mine?.emoji === emoji
    setReactions((rs) => [...rs.filter((r) => !(r.message_id === m.id && r.user_id === me)), ...(off ? [] : [{ message_id: m.id, user_id: me, emoji }])])
    const { error } = off
      ? await supabase.from('message_reactions').delete().eq('message_id', m.id).eq('user_id', me)
      : await supabase.from('message_reactions').upsert({ message_id: m.id, user_id: me, emoji })
    if (error) { notify(errMsg(error)); loadReactions() }
  }

  useEffect(() => {
    load()
    const ch = liveChannel(`msgs-${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` },
        (p) => { setMessages((ms) => ms.some((m) => m.id === p.new.id) ? ms : [...ms, p.new as Message]); markRead((p.new as Message).created_at) })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages', filter: `conversation_id=eq.${id}` },
        // Les grosses colonnes inchangées (message chiffré d'une photo) ne sont pas renvoyées lors d'une modif
        // (épinglage) : on garde celles qu'on a, sinon la photo disparaît jusqu'au rechargement
        (p) => setMessages((ms) => ms.map((m) => (m.id === p.new.id ? keepBig(m, p.new as Message) : m))))
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'messages' },
        (p) => setMessages((ms) => ms.filter((m) => m.id !== (p.old as { id: number }).id)))
      .subscribe()
    const off = onSent((m) => { if (m.conversation_id === id) setMessages((ms) => ms.some((x) => x.id === m.id) ? ms : [...ms, m]) })
    // rafraîchit les durées d'épinglage restantes
    const t = window.setInterval(() => tick((x) => x + 1), 60e3)
    return () => { supabase.removeChannel(ch); window.clearInterval(t); off() }
  }, [id, markRead, load])

  const keepMsg = (m: Message) => (!filter.kinds.length || filter.kinds.some((k) => k === 'pinned' ? isPinned(m) : k === 'polls' ? !!m.poll_id : k === 'photos' ? isPhotoMsg(m) : k === 'files' ? m.media_kind === 'file' : m.kind === 'activity'))
    && (!filter.authors.length || filter.authors.includes(m.author_id ?? ''))
  const keep = (it: Item) => !active || (!!it.m && keepMsg(it.m))
  const sentIds = new Set(messages.map((m) => m.client_id))
  const waiting = pending.filter((p) => !sentIds.has(p.client_id))
  // Bas de la conversation : d'un coup à l'ouverture, en douceur quand un message arrive
  const opened = useRef(false)
  const openedAt = useRef(Date.now())
  const lastWaiting = useRef(waiting.length)
  useLayoutEffect(() => {
    const sending = waiting.length > lastWaiting.current
    lastWaiting.current = waiting.length
    if (!opened.current || !messages.length) bottom.current?.scrollIntoView()
    else if (atBottomRef.current || sending) bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    else return
    opened.current = messages.length > 0
    markSeen()
  }, [messages.length, waiting.length]) // eslint-disable-line react-hooks/exhaustive-deps
  // Filtre épinglés : les autres messages se replient (CSS) ; on suit le bas pendant l'animation
  useEffect(() => {
    const end = Date.now() + 400
    let raf = 0
    const follow = () => { bottom.current?.scrollIntoView({ block: 'end' }); if (Date.now() < end) raf = requestAnimationFrame(follow) }
    follow()
    return () => cancelAnimationFrame(raf)
  }, [filter.kinds.join(), filter.authors.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  // Clavier ouvert / fermé : on garde les derniers messages visibles, comme WhatsApp
  useEffect(() => {
    const keep = () => { if (atBottomRef.current) bottom.current?.scrollIntoView({ block: 'end' }) }
    window.addEventListener('app-resize', keep)
    return () => window.removeEventListener('app-resize', keep)
  }, [])

  // Remonter : quand le haut de la liste approche, on dessine (ou charge) les messages précédents, sans faire sauter l'écran
  const scrollAnchor = useRef<{ h: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const a = scrollAnchor.current, el = bottom.current?.closest('.content') as HTMLElement | null
    if (!a || !el) return
    scrollAnchor.current = null
    el.scrollTop = a.top + (el.scrollHeight - a.h)
  })
  const growRef = useRef<() => void>(() => {})
  const canGrow = useRef(false)
  useEffect(() => {
    const el = top.current, root = bottom.current?.closest('.content') as HTMLElement | null
    if (!el || !root || !canGrow.current) return
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && opened.current) growRef.current() }, { root, rootMargin: '600px 0px 0px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [limit, messages.length, hasMore, loaded])
  // citation touchée hors de la fenêtre : on agrandit la fenêtre, puis on y va
  const pendingJump = useRef<string | null>(null)
  useEffect(() => {
    const k = pendingJump.current
    if (!k) return
    pendingJump.current = null
    const el = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(k)}"]`)
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash') }
  }, [limit])

  if (c.notFound) return <Screen header={<><BackButton to="/" /><h1>Introuvable</h1><span className="icon-btn" /></>}><p className="empty">Cette conversation n'existe plus ou tu n'en fais plus partie.</p></Screen>

  // Activité des outils (par outil) : réglage de la conv, sinon celui par défaut (Paramètres). Le filtre « Activité » la montre toujours.
  const showTools = c.mine?.show_tools ?? profile?.show_tools_default ?? DEFAULT_SHOW
  // conversation supprimée puis revenue (nouveau message) : l'ancien historique reste effacé pour moi
  const hiddenAt = c.mine?.hidden_at ?? null
  const visible = hiddenAt ? messages.filter((m) => m.created_at > hiddenAt) : messages
  const allShown = filter.kinds.includes('activity') ? visible : visible.filter((m) => m.kind !== 'activity' || (!!m.tool && showTools.includes(m.tool)))
  // fenêtre dessinée : les `limit` derniers (tout, quand un filtre est actif)
  const shown = active ? allShown : allShown.slice(-limit)
  const moreAbove = !active && (allShown.length > limit || hasMore)
  canGrow.current = moreAbove
  growRef.current = () => {
    if (allShown.length > limit) { keepScroll(); setLimit((l) => l + PAGE) }
    if (allShown.length <= limit + PAGE && hasMore) loadOlder().then(() => { keepScroll(); setLimit((l) => l + PAGE) })
  }
  myReadRef.current = c.mine?.last_read_at
  // Vus (comme Insta) : chaque membre est placé sous le dernier message qu'il a lu. Rien sous ses propres messages
  // (il les a forcément vus) ; masqué quand un filtre est actif.
  const seenBy = new Map<number, Member[]>()
  if (!active) for (const r of c.members) {
    if (r.user_id === me || !r.profiles || !r.last_read_at) continue
    const t = Date.parse(r.last_read_at)
    let target: Message | undefined
    for (let i = shown.length - 1; i >= 0; i--) if (shown[i].author_id === r.user_id || Date.parse(shown[i].created_at) <= t) { target = shown[i]; break }
    if (!target || target.author_id === r.user_id) continue
    seenBy.set(target.id, [...(seenBy.get(target.id) ?? []), r])
  }
  const seenRow = (m: Message | undefined) => {
    const who = m && seenBy.get(m.id)
    return who && <SeenRow key={`seen-${m.id}`} who={who} onOpen={() => setSeenSheet(who)} />
  }
  // Messages + envois en cours, puis regroupés : même auteur à moins de 5 min = une seule bulle.
  // Clé = client_id quand il existe : l'envoi en cours devient le message reçu sans rien redessiner.
  const items: Item[] = [
    ...shown.map((m) => ({ key: m.client_id ?? `m${m.id}`, m, author: m.author_id, created_at: m.created_at })),
    ...waiting.map((p) => ({ key: p.client_id, p, author: p.author_id, created_at: p.created_at })),
  ]
  const groups: Item[][] = []
  items.forEach((it, i) => {
    const prev = items[i - 1]
    // un sondage ou un message épinglé a sa propre bulle (jaune pour l'épinglé)
    const alone = (x: Item) => !!x.m && (!!x.m.poll_id || isPinned(x.m) || x.m.kind === 'activity' || x.m.kind === 'member')
    // un « vu » sous un message coupe la bulle à cet endroit
    if (prev && follows(prev, it) && !alone(prev) && !alone(it) && !(prev.m && seenBy.has(prev.m.id))) groups[groups.length - 1].push(it)
    else groups.push([it])
  })
  const selPlain = selected && plainOf(selected)
  // nouveaux messages des autres arrivés depuis l'activation du filtre et masqués par lui
  const hiddenNew = active ? shown.filter((m) => m.author_id !== me && Date.parse(m.created_at) > since && !keepMsg(m)).length : 0
  const unseen = atBottom ? 0 : shown.filter((m) => m.author_id !== me && m.kind !== 'activity' && m.kind !== 'member' && !seen.current.has(m.id)).length
  const recent = (iso: string) => Date.parse(iso) > openedAt.current
  // Glisser vers la droite : on répond au message touché (ou au dernier de la bulle)
  // message visé par un glisser : la ligne touchée, sinon le dernier message visible de la bulle
  const swipedMsg = (g: Item[], target: HTMLElement) => {
    const mid = Number(target.closest<HTMLElement>('[data-mid]')?.dataset.mid)
    const m = g.find((it) => it.m?.id === mid)?.m ?? [...g].reverse().find((it) => it.m && keep(it))?.m
    return m && !m.deleted_at ? m : null
  }
  const startReply = (g: Item[], target: HTMLElement) => {
    const m = swipedMsg(g, target)
    if (!m) return
    const pl = plainOf(m)
    const x = pl?.text ? (m.poll_id ? withPollEmoji(pl.text, pollEmojiOf(m.poll_id)) : pl.text).slice(0, 140) : pl?.photo ? (pl.photo.v ? '🎬 Vidéo' : '📷 Photo') : pl?.file ? `📎 ${pl.file.n}` : m.poll_id ? `${pollEmojiOf(m.poll_id)} Sondage` : '…'
    setReply({ c: m.client_id ?? `m${m.id}`, a: m.author_id, x })
  }
  // toucher la citation : on remonte au message d'origine (s'il est chargé)
  jumpRef.current = (key: string) => jump(key)
  const jump = (key: string) => {
    const el = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
    if (!el) {
      const i = allShown.findIndex((m) => (m.client_id ?? `m${m.id}`) === key)
      if (i < 0 || active) return notify('Message trop ancien : il n\'est plus affiché.')
      pendingJump.current = key
      keepScroll(); setLimit(Math.max(limit, allShown.length - i + 5))
      return
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash')
  }
  // messages supprimés : leur citation dans une réponse est masquée aussi
  const goneKeys = new Set(messages.filter((m) => m.deleted_at).map((m) => m.client_id ?? `m${m.id}`))
  const whoName = (uid: string | null) => uid === me ? 'Toi' : names.get(uid ?? '') ?? 'Ancien membre'
  const kindLabel = { pinned: <><IconPin size={14} filled /> Épinglés</>, polls: <><IconPoll size={14} /> Sondages</>, photos: <><IconImage size={14} /> Photos</>, files: <><IconClip size={14} /> Fichiers</>, activity: <><IconBell size={14} /> Activité</> }

  const act = async (fn: () => PromiseLike<{ error: unknown }>) => {
    const { error } = await fn()
    if (error) notify(errMsg(error))
    setSelected(null)
  }
  const pin = (until: Date | null) => selected && act(() => supabase.rpc('pin_message', { msg: selected.id, until: until?.toISOString() ?? null }))
  const quickPin = async (m: Message) => {
    setQuick(null)
    const { error } = await (isPinned(m) ? supabase.rpc('unpin_message', { msg: m.id }) : supabase.rpc('pin_message', { msg: m.id, until: null }))
    if (error) notify(errMsg(error))
  }
  const reactsOf = (mid: number) => reactions.filter((r) => r.message_id === mid)
  const hiddenSnap = (it: Item) => !!it.m && isHiddenSnap(it.m, me)
  const snapOf = (m: Message): Snap[] => { const p = plainOf(m); return p?.photo ? [{ id: m.id, photo: p.photo, at: m.created_at, text: p.text || undefined, who: whoName(m.author_id) }] : [] }
  // Dans une bulle : les photos / vidéos pas encore vues forment une vignette « à voir » ; 3 photos ou plus
  // envoyées à la suite (sans texte) forment une grille des 4 premières
  const segsOf = (g: Item[]): Seg[] => {
    const bare = (it: Item) => {
      if (!it.m || it.m.deleted_at || isPinned(it.m) || hiddenSnap(it)) return false
      const p = plainOf(it.m)
      return !!p?.photo && !p.text && !p.reply
    }
    const out: Seg[] = []
    for (let j = 0; j < g.length;) {
      let k = j
      if (hiddenSnap(g[j])) { while (k < g.length && hiddenSnap(g[k])) k++; out.push({ kind: 'stub', its: g.slice(j, k), j }); j = k; continue }
      if (bare(g[j])) { while (k < g.length && bare(g[k])) k++; if (k - j >= 3) { out.push({ kind: 'grid', its: g.slice(j, k), j }); j = k; continue } }
      out.push({ kind: 'one', its: [g[j]], j }); j++
    }
    return out
  }

  return (
    <Screen className="chat-screen" header={<>
      <BackButton to={backTo} />
      <Link to={`/c/${id}/settings`} className="chat-title">
        <Avatar name={c.title} url={c.conv?.is_group ? c.conv.avatar_url : c.other?.avatar_url} size={38} group={c.members.length > 2} />
        <span className="chat-title-text"><span>{c.title}</span>
          <small>{c.conv?.is_group ? `${c.members.length} membres${c.conv.event_date ? ` · ${eventLabel(c.conv.event_date)}` : ''}` : 'Infos de la discussion'}</small></span>
      </Link>
      <HeaderMenu convId={id} />
      <button className={`icon-btn chat-filter${active ? ' on' : ''}`} onClick={() => setFilterOpen(true)}
        aria-label={hiddenNew ? `Filtrer les messages (${hiddenNew} nouveaux masqués)` : 'Filtrer les messages'}><IconFilter filled={active} />
        {hiddenNew > 0 && <span className="filter-dot fade-in">{hiddenNew > 3 ? '+' : hiddenNew}</span>}</button>
    </>} footer={!active && c.mine && <div className="chat-foot">
      <KeyChangeBar members={c.members} me={me} />
      {!atBottom && <button className="scroll-down pop-in" onClick={toBottom} aria-label={unseen ? `${unseen} nouveaux messages` : 'Aller en bas'}>
        <IconArrowDown />{unseen > 0 && <span className="scroll-badge">{unseen > 99 ? '99+' : unseen}</span>}</button>}
      {c.can('write')
        ? <Composer key={id} convId={id} members={c.members} me={me} canMentionAll={c.can('mention_all')}
            reply={reply} replyName={reply ? whoName(reply.a) : ''} onCancelReply={() => setReply(null)} />
        : <div className="composer-locked">Seuls les admins peuvent écrire dans ce groupe.</div>}
    </div>}>
      <div className="messages">
        {active && <div className="filter-chips-bar fade-in">
          {filter.kinds.map((k) => <span key={k} className="filter-chip">{kindLabel[k]}
            <button onClick={() => setFilter({ ...filter, kinds: flip(filter.kinds, k) })} aria-label="Retirer ce critère"><IconClose size={14} /></button></span>)}
          {filter.authors.map((a) => <span key={a} className="filter-chip">
            <Avatar name={names.get(a) ?? '?'} url={c.members.find((m) => m.user_id === a)?.profiles?.avatar_url} size={20} /> {a === me ? 'Moi' : names.get(a) ?? '?'}
            <button onClick={() => setFilter({ ...filter, authors: flip(filter.authors, a) })} aria-label="Retirer ce critère"><IconClose size={14} /></button></span>)}
          {filter.kinds.length + filter.authors.length > 1 && <button className="filter-clear" onClick={() => setFilter(NO_FILTER)}>Tout effacer</button>}
        </div>}
        {active && !items.some(keep) && <p className="empty fade-in">Aucun message.</p>}
        {!loaded && !items.length && <ChatSkeleton />}
        {loaded && !active && !items.length && <EmptyState icon={<IconChat size={34} />} title="Aucun message pour l'instant"
          text={c.conv?.is_group ? 'Lance la discussion avec le groupe.' : 'Lance la discussion !'}
          action={c.mine && c.can('write') ? <button className="btn primary" onClick={() => queueMessage({ conversation_id: id, author_id: me, content: 'Salut ! 👋', mentions: [], mention_all: false })}>Dire bonjour 👋</button> : undefined} />}
        <div ref={top} />
        {moreAbove && loaded && <div className="chat-more muted small">Messages précédents…</div>}
        {groups.map((g, gi) => {
          const first = g[0]
          const mine = first.author === me
          const pinnedLine = (it: Item) => !!it.m && isPinned(it.m)
          const name = names.get(first.author ?? '') ?? 'Ancien membre'
          const showWho = !mine && !!c.conv?.is_group
          const day = dayLabel(first.created_at)
          const newDay = !active && (gi === 0 || dayLabel(groups[gi - 1][0].created_at) !== day)
          const arrive = !mine && recent(first.created_at) ? ' arrive' : ''
          // arrivée / départ / exclusion : simple ligne centrée
          if (first.m?.kind === 'member') return <div key={first.key} className={`msg-block${arrive}`}>
            {newDay && <div className="day-sep"><span>{day}</span></div>}
            <Fold hidden={!keep(first)}>
              <div className="member-event"><span>{first.m.content}</span></div>
              {seenRow(first.m)}
            </Fold>
          </div>
          if (first.m?.kind === 'activity') return <div key={first.key} className={`msg-block${arrive}`}>
            {newDay && <div className="day-sep"><span>{day}</span></div>}
            <Fold hidden={!keep(first)}>
              <Activity m={first.m} who={first.author === me ? 'Toi' : name}
                onOpen={() => first.m!.tool && first.m!.tool_id && nav(`/${TOOL_PATH[first.m!.tool]}/${first.m!.tool_id}`, { state: { from: `/c/${id}`, root: `/c/${id}` } })} />
              {seenRow(first.m)}
            </Fold>
          </div>
          return <div key={first.key} className={`msg-block${arrive}`}>
            {newDay && <div className="day-sep"><span>{day}</span></div>}
            <Fold hidden={!g.some(keep)}>
              <SwipeRow
                onRight={!c.mine || !c.can('write') || active || g.every((it) => !it.m) ? undefined : (t) => startReply(g, t)}
                onLeft={!c.mine || !c.can('pin') || active || g.every((it) => !it.m) ? undefined : (t) => { const m = swipedMsg(g, t); if (m) quickPin(m) }}
                leftPinned={(t) => { const m = swipedMsg(g, t); return !!m && isPinned(m) }}>
              <div className={`msg-row${mine ? ' mine' : ''}`}>
                {showWho && <span className="msg-avatar"><Avatar name={name} url={c.members.find((m) => m.user_id === first.author)?.profiles?.avatar_url} size={30} /></span>}
                <div onPointerDown={(e) => { bubbleTap.current = (e.target as HTMLElement).closest('.fold.line, button, a') ? null : { x: e.clientX, y: e.clientY, t: Date.now() } }}
                  onPointerUp={(e) => {
                    // toucher le nom ou le bord de la bulle = comme toucher son dernier message
                    const d = bubbleTap.current; bubbleTap.current = null
                    const lastM = [...g].reverse().find((it) => it.m && keep(it) && !it.m.deleted_at)?.m
                    if (d && lastM && Date.now() - d.t < 450 && Math.abs(e.clientX - d.x) < 10 && Math.abs(e.clientY - d.y) < 10) setQuick((q) => q?.id === lastM.id ? null : lastM)
                  }}
                  className={`bubble${mine ? ' mine' : ''}${g.some((it) => it.m?.poll_id) ? ' has-poll' : ''}${g.every(pinnedLine) ? ' pinned' : ''}${!mine && g.some((it) => { const pl = it.m && plainOf(it.m); return !!pl && (pl.mention_all || pl.mentions.includes(me)) }) ? ' mentioned' : ''}`}>
                  {showWho && <div className="bubble-name" style={{ color: colorOf(name) }}>{name}</div>}
                  {segsOf(g).map(({ kind, its, j }) => {
                    const it = its[0], lastIt = its[its.length - 1]
                    if (kind === 'stub') return <Fold key={it.key} line hidden={!its.some(keep)} dataKey={it.key} mid={it.m?.id} arrive={j > 0 && !mine && recent(it.created_at)}>
                      <SnapStub ms={its.map((x) => x.m!)} plainOf={plainOf} onOpen={() => setSnaps(its.flatMap((x) => snapOf(x.m!)))} />
                    </Fold>
                    if (kind === 'grid') return <Fold key={it.key} line hidden={!its.some(keep)} dataKey={it.key} mid={it.m?.id} arrive={j > 0 && !mine && recent(it.created_at)}>
                      <PhotoGrid ms={its.map((x) => x.m!)} plainOf={plainOf} mine={mine} last={j + its.length === g.length}
                        onPhoto={setViewPhoto} onMenu={(m) => { setSelected(m); setSelGroup(its.map((x) => x.m!)) }} at={lastIt.created_at} />
                    </Fold>
                    return <Fold key={it.key} line hidden={!keep(it)} dataKey={it.key} mid={it.m?.id} arrive={j > 0 && !mine && recent(it.created_at)}>
                    {it.m ? <Line m={it.m} plain={plainOf(it.m)} mine={mine} names={names} last={j === g.length - 1} onPhoto={setViewPhoto}
                        replyName={whoName} onJump={jumpStable} gone={(k) => goneKeys.has(k)} minute={minute}
                        onMenu={() => setSelected(it.m!)} onTap={() => setQuick((q) => q?.id === it.m!.id ? null : it.m!)}
                        reactions={reactsOf(it.m.id)} me={me} onReactions={(e) => { setReactsFor(it.m!.id); setReactTab(e) }} />
                      : <PendingLine p={it.p!} replyName={whoName} />}
                  </Fold>
                  })}
                </div>
              </div>
              </SwipeRow>
              {quick && g.some((it) => it.m?.id === quick.id) && <QuickBar mine={mine} indent={showWho}
                picked={reactions.find((r) => r.message_id === quick.id && r.user_id === me)?.emoji}
                pinned={isPinned(quick)} canPin={c.can('pin')}
                onReact={(e) => react(quick, e)} onPin={() => quickPin(quick)} onMore={() => { const m = quick; setQuick(null); setSelected(m) }}
                onAll={() => { const m = quick; setQuick(null); setEmojiFor(m) }} />}
              {seenRow(g[g.length - 1].m)}
            </Fold>
          </div>
        })}
        <div ref={bottom} />
      </div>

      {/* Visionneuse : toutes les photos de la conv, de la plus ancienne à la plus récente (balayer pour passer de l'une à l'autre) */}
      <Lightbox photo={viewPhoto} photos={viewPhoto ? visible.filter((m) => !isHiddenSnap(m, me)).map((m) => plainOf(m)?.photo).filter((p): p is PhotoRef => !!p) : undefined}
        onClose={() => setViewPhoto(null)} dateOf={(p) => visible.find((m) => plainOf(m)?.photo?.path === p.path)?.created_at} />
      <SnapViewer snaps={snaps} onClose={() => setSnaps(null)} />
      <Sheet top open={filterOpen} onClose={() => setFilterOpen(false)} title="Filtrer les messages">
        <div className="filter-sheet">
          <div className="filter-chips">
            {([[null, 'Tous', null, visible.length],
              ['pinned', 'Épinglés', <IconPin size={15} />, visible.filter((m) => isPinned(m)).length],
              ['polls', 'Sondages', <IconPoll size={15} />, visible.filter((m) => m.poll_id).length],
              ['photos', 'Photos', <IconImage size={15} />, visible.filter(isPhotoMsg).length],
              ['files', 'Fichiers', <IconClip size={15} />, visible.filter((m) => m.media_kind === 'file').length],
              ['activity', 'Activité', <IconBell size={15} />, visible.filter((m) => m.kind === 'activity').length]] as [Kind | null, string, React.ReactNode, number][])
              .map(([k, label, icon, n]) => (
                <button key={String(k)} className={`fchip${(k ? filter.kinds.includes(k) : !active) ? ' on' : ''}`}
                  onClick={() => setFilter(k ? { ...filter, kinds: flip(filter.kinds, k) } : NO_FILTER)} aria-pressed={k ? filter.kinds.includes(k) : !active}>
                  {icon}{label}<small>{n}</small>
                </button>
              ))}
          </div>
          <div className="sgroup-title">Messages de</div>
          <div className="sgroup-card">
            {c.members.filter((m) => m.profiles).map((m) => {
              const on = filter.authors.includes(m.user_id)
              return <button key={m.user_id} className={`srow${on ? ' on' : ''}`} onClick={() => setFilter({ ...filter, authors: flip(filter.authors, m.user_id) })} aria-pressed={on}>
                <Avatar name={m.profiles!.display_name} url={m.profiles!.avatar_url} size={28} />
                <span className="srow-text">{m.user_id === me ? 'Moi' : m.profiles!.display_name}</span>
                <span className="filter-right"><small>{visible.filter((x) => x.author_id === m.user_id && x.kind !== 'activity').length}</small>
                  <span className="round-check">{on && <IconCheck size={14} />}</span></span>
              </button>
            })}
          </div>
          <p className="muted small filter-hint">Plusieurs critères possibles : par ex. Sondages + Léa = les sondages de Léa.</p>
          <button className="btn primary wide" onClick={() => setFilterOpen(false)}>
            {active ? `Voir ${items.filter(keep).length} message${items.filter(keep).length > 1 ? 's' : ''}` : 'Fermer'}</button>
        </div>
      </Sheet>

      <Sheet open={!!seenSheet} onClose={() => setSeenSheet(null)} title="Vu par">
        {seenSheet && <div className="sgroup-card who-list">
          {seenSheet.map((r) => <div key={r.user_id} className="srow">
            <Avatar name={r.profiles!.display_name} url={r.profiles!.avatar_url} size={32} />
            <span className="srow-text">{r.profiles!.display_name}</span>
          </div>)}
        </div>}
      </Sheet>
      {(() => {
        const rs = reactsFor == null ? [] : reactsOf(reactsFor)
        const emojis = [...new Set(rs.map((r) => r.emoji))]
        const list = rs.filter((r) => !reactTab || r.emoji === reactTab)
          .sort((a, b) => (a.user_id === me ? -1 : b.user_id === me ? 1 : whoName(a.user_id).localeCompare(whoName(b.user_id))))
        const msg = messages.find((m) => m.id === reactsFor)
        return <Sheet open={reactsFor != null && rs.length > 0} onClose={() => setReactsFor(null)} title="Réactions">
          {emojis.length > 1 && <div className="react-tabs">
            <button className={!reactTab ? 'on' : ''} onClick={() => setReactTab(null)}>Tous <small>{rs.length}</small></button>
            {emojis.map((e) => <button key={e} className={reactTab === e ? 'on' : ''} onClick={() => setReactTab(e)}>{e} <small>{rs.filter((r) => r.emoji === e).length}</small></button>)}
          </div>}
          <div className="sgroup-card who-list">
            {list.map((r) => {
              const p = c.members.find((m) => m.user_id === r.user_id)?.profiles
              const mineR = r.user_id === me
              return <button key={r.user_id} className="srow" disabled={!mineR}
                onClick={() => { if (mineR && msg) { setReactsFor(null); react(msg, r.emoji) } }}>
                <Avatar name={p?.display_name ?? whoName(r.user_id)} url={p?.avatar_url} size={32} />
                <span className="srow-text">{mineR ? 'Toi' : whoName(r.user_id)}{mineR && <small>Touche pour retirer</small>}</span>
                <span className="who-emoji">{r.emoji}</span>
              </button>
            })}
          </div>
        </Sheet>
      })()}

      <EmojiPicker open={!!emojiFor} onClose={() => setEmojiFor(null)}
        picked={emojiFor ? reactions.find((r) => r.message_id === emojiFor.id && r.user_id === me)?.emoji : undefined}
        onPick={(e) => { const m = emojiFor; setEmojiFor(null); if (m) react(m, e) }} />

      {(() => {
        const m = selected
        const pl = m ? selPlain : undefined
        const mineSel = !!m && m.author_id === me
        // lu par : membres (ni moi ni l'auteur) dont la lecture va au-delà du message
        const readers = m ? c.members.filter((r) => r.user_id !== me && r.user_id !== m.author_id && r.profiles && r.last_read_at && Date.parse(r.last_read_at) >= Date.parse(m.created_at))
          .map((r) => ({ id: r.user_id, name: r.profiles!.display_name, avatar_url: r.profiles!.avatar_url })) : []
        const canWrite = !!c.mine && c.can('write')
        return <MessageMenu open={!!m} onClose={() => setSelected(null)} mine={mineSel} author={m ? whoName(m.author_id) : ''} at={m?.created_at ?? ''}
          preview={m && <MenuPreview m={m} plain={pl ?? undefined} names={names} />}
          emojis={EMOJIS} picked={m ? reactions.find((r) => r.message_id === m.id && r.user_id === me)?.emoji : undefined}
          onReact={(e) => { if (m) { setSelected(null); react(m, e) } }}
          onAllEmojis={() => { setEmojiFor(m); setSelected(null) }}
          onReply={canWrite && m ? () => {
            const x = pl?.text ? (m.poll_id ? withPollEmoji(pl.text, pollEmojiOf(m.poll_id)) : pl.text).slice(0, 140) : pl?.photo ? (pl.photo.v ? '🎬 Vidéo' : '📷 Photo') : pl?.file ? `📎 ${pl.file.n}` : m.poll_id ? `${pollEmojiOf(m.poll_id)} Sondage` : '…'
            setReply({ c: m.client_id ?? `m${m.id}`, a: m.author_id, x }); setSelected(null)
          } : undefined}
          onCopy={pl?.text ? () => { navigator.clipboard?.writeText(pl.text); setSelected(null) } : undefined}
          pin={m && c.can('pin') ? { pinned: isPinned(m), until: m.pinned_until, onPin: pin, onUnpin: () => act(() => supabase.rpc('unpin_message', { msg: m.id })) } : undefined}
          onDelete={m && (mineSel || c.can('delete_others')) ? async () => {
            setSelected(null)  // le menu se ferme : la confirmation reste bien visible
            const what = pl?.photo ? (pl.photo.v ? 'cette vidéo' : 'cette photo') : pl?.file ? 'ce fichier' : 'ce message'
            if (await ask(`Supprimer ${what} pour tout le monde ?`)) act(() => supabase.rpc('delete_message', { msg: m.id }))
          } : undefined}
          readers={mineSel || c.conv?.is_group ? readers : null}
          reacts={m ? reactsOf(m.id).map((r) => { const p = c.members.find((x) => x.user_id === r.user_id)?.profiles
            return { id: r.user_id, name: r.user_id === me ? 'Toi' : whoName(r.user_id), avatar_url: p?.avatar_url, emoji: r.emoji } })
            .sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : a.name.localeCompare(b.name))) : []}
          download={(() => {
            if (!m || !pl) return undefined
            const close = () => setSelected(null)
            const fail = (e: unknown) => notify(errMsg(e))
            const grid = selGroup?.some((x) => x.id === m.id) ? selGroup.flatMap((x) => { const p = plainOf(x)?.photo; return p ? [{ p, at: x.created_at }] : [] }) : []
            const all = grid.length > 1 ? { n: grid.length, run: () => { close(); downloadPhotosZip(grid).then((k) => { if (k) notify(`${k} photo${k > 1 ? 's' : ''} indisponible${k > 1 ? 's' : ''} (pas dans l'archive).`) }).catch(fail) } } : undefined
            if (pl.photo) { const ph = pl.photo; return { label: ph.v ? 'Télécharger la vidéo' : 'Télécharger la photo', run: () => { close(); downloadPhoto(ph, m.created_at).catch(fail) }, all } }
            if (pl.file) { const f = pl.file; return { label: 'Télécharger le fichier', run: () => { close(); saveChatFile(f).catch(fail) } } }
          })()} />
      })()}
    </Screen>
  )
}

function keepBig(old: Message, upd: Message): Message {
  const m = { ...old, ...upd }
  // message supprimé : on ne remet surtout pas l'ancien contenu
  if (upd.deleted_at) return { ...m, content: null, ciphertext: null, has_media: false, poll_id: null }
  for (const k of ['ciphertext', 'content', 'epoch', 'client_id'] as const) if (upd[k] == null && old[k] != null) (m as Record<string, unknown>)[k] = old[k]
  return m
}

/** Aperçu du message dans le menu d'appui long (texte limité à quelques lignes, photo en petit) */
function MenuPreview({ m, plain, names }: { m: Message; plain: Plain | undefined; names: Map<string, string> }) {
  if (!plain) return <i className="muted">🔒 Déchiffrement…</i>
  if (plain.status === 'locked' || plain.status === 'invalid') return <i className="muted">{plain.status === 'locked' ? '🔒 Message illisible' : '⚠️ Message altéré'}</i>
  return <>
    {plain.photo && <div className="mm-photo"><Photo photo={plain.photo} square /></div>}
    {plain.file && <div className="mm-file">📎 {plain.file.n}</div>}
    {m.poll_id && !plain.text && <div>{pollEmojiOf(m.poll_id)} Sondage</div>}
    {plain.text && <div className="mm-text">{renderMentions(m.poll_id ? withPollEmoji(plain.text, pollEmojiOf(m.poll_id)) : plain.text, names)}</div>}
  </>
}

/** Photo ou vidéo (les anciens messages avec photo n'ont pas de media_kind) */
const isPhotoMsg = (m: Message) => !!m.has_media && m.media_kind !== 'file'

type Seg = { kind: 'one' | 'grid' | 'stub'; its: Item[]; j: number }

/** Photos / vidéos pas encore vues : une seule vignette, touche = plein écran façon Snap (ensuite elles s'affichent) */
function SnapStub({ ms, plainOf, onOpen }: { ms: Message[]; plainOf: (m: Message) => Plain | undefined; onOpen: () => void }) {
  const vids = ms.filter((m) => m.media_kind === 'video' || plainOf(m)?.photo?.v).length
  const pics = ms.length - vids
  const one = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`
  const label = !vids ? (pics > 1 ? one(pics, 'photo') : 'Photo') : !pics ? (vids > 1 ? one(vids, 'vidéo') : 'Vidéo') : `${one(pics, 'photo')} et ${one(vids, 'vidéo')}`
  const ready = ms.some((m) => plainOf(m)?.photo)
  return (
    <button className={`snap-stub${vids && !pics ? ' video' : ''}`} onClick={(e) => { e.stopPropagation(); if (ready) onOpen() }}>
      <span className="snap-stub-icon">{vids && !pics ? <IconPlay size={18} /> : <IconImage size={18} />}</span>
      <span className="snap-stub-text"><b>{label}</b><small>{ready ? 'Touche pour voir' : '🔒 Déchiffrement…'}</small></span>
      <span className="msg-meta">{hhmm(new Date(ms[ms.length - 1].created_at))}</span>
    </button>
  )
}

/** 3 photos ou plus d'affilée : grille des 4 premières (+N sur la 4e) ; toucher = visionneuse, appui long = menu de cette photo */
function PhotoGrid({ ms, plainOf, mine, last, at, onPhoto, onMenu }: {
  ms: Message[]; plainOf: (m: Message) => Plain | undefined; mine: boolean; last: boolean; at: string
  onPhoto: (p: PhotoRef) => void; onMenu: (m: Message) => void
}) {
  return (
    <div className={`line has-photo photo-grid n${Math.min(4, ms.length)}`}>
      {ms.slice(0, 4).map((m, i) => <GridTile key={m.id} m={m} photo={plainOf(m)!.photo!} more={i === 3 ? ms.length - 4 : 0} onPhoto={onPhoto} onMenu={onMenu} />)}
      <span className="msg-meta photo-meta">{hhmm(new Date(at))}{mine && last && <span className="tick" aria-label="Envoyé">✓</span>}</span>
    </div>
  )
}
function GridTile({ m, photo, more, onPhoto, onMenu }: { m: Message; photo: PhotoRef; more: number; onPhoto: (p: PhotoRef) => void; onMenu: (m: Message) => void }) {
  const press = useLongPress(() => onMenu(m), () => {})
  return <div className="grid-tile" {...press}><Photo photo={photo} square more={more} onOpen={() => onPhoto(photo)} /></div>
}

/** Enveloppe qui replie / déplie son contenu en fondu (filtre des messages épinglés) ; `line` : une ligne dans une bulle */
function Fold({ hidden, line, children, dataKey, mid, arrive }: { hidden: boolean; line?: boolean; children: React.ReactNode; dataKey?: string; mid?: number; arrive?: boolean }) {
  return <div className={`fold${hidden ? ' out' : ''}${line ? ' line' : ''}${arrive ? ' arrive' : ''}`} aria-hidden={hidden} data-key={dataKey} data-mid={mid}><div className="fold-in">{children}</div></div>
}

/** Glisser une bulle vers la droite pour y répondre, vers la gauche pour l'épingler (ou la désépingler).
 *  Le défilement vertical, le toucher (smileys) et l'appui long (menu) restent gérés ailleurs :
 *  le glisser ne démarre qu'après 12 px nettement horizontaux. Sans callback, le sens est désactivé. */
function SwipeRow({ onRight, onLeft, leftPinned, children }: {
  onRight?: (target: HTMLElement) => void; onLeft?: (target: HTMLElement) => void
  leftPinned?: (target: HTMLElement) => boolean; children: ReactNode
}) {
  const [dx, setDx] = useState(0)
  const [pinnedNow, setPinnedNow] = useState(false)
  const st = useRef<{ x: number; y: number; on: boolean; t: HTMLElement; dx: number; id: number } | null>(null)
  const TRIGGER = 56
  const end = (ok: boolean) => {
    const s = st.current; st.current = null
    if (!s?.on) return
    swallowNextClick()  // pas de clic (photo, lien) au relâchement
    if (ok && s.dx >= TRIGGER) onRight?.(s.t)
    else if (ok && s.dx <= -TRIGGER) onLeft?.(s.t)
    setDx(0)
  }
  const p = Math.min(1, Math.abs(dx) / TRIGGER)
  // au-delà du seuil, la bulle résiste (comme un élastique)
  const elastic = (d: number) => d < TRIGGER ? d : TRIGGER + (d - TRIGGER) * 0.25
  return (
    <div className={`swipe-row${dx ? ' dragging' : ''}`}
      onPointerDown={(e) => {
        if ((!onRight && !onLeft) || e.button > 0 || (e.target as HTMLElement).closest('input, .poll, .react-chips, .quick-bar')) return
        st.current = { x: e.clientX, y: e.clientY, on: false, t: e.target as HTMLElement, dx: 0, id: e.pointerId }
      }}
      onPointerMove={(e) => {
        const s = st.current
        if (!s || e.pointerId !== s.id) return
        const ddx = e.clientX - s.x, ddy = e.clientY - s.y
        if (!s.on) {
          const horiz = Math.abs(ddx) > 12 && Math.abs(ddx) > Math.abs(ddy) * 2
          if (horiz && (ddx > 0 ? onRight : onLeft)) {
            s.on = true
            if (ddx < 0) setPinnedNow(!!leftPinned?.(s.t))
            try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* rien */ }
          } else if (Math.abs(ddy) > 10 || horiz) { st.current = null; return }
          else return
        }
        // le sens est fixé au départ : on ne repasse pas de l'autre côté
        s.dx = s.dx > 0 || (s.dx === 0 && ddx > 0) ? Math.max(0, elastic(ddx)) : Math.min(0, -elastic(-ddx))
        setDx(Math.max(-(TRIGGER + 30), Math.min(s.dx, TRIGGER + 30)))
      }}
      onPointerUp={() => end(true)} onPointerCancel={() => end(false)}>
      {dx > 0 && <span className={`swipe-icon${p >= 1 ? ' ready' : ''}`} style={{ opacity: p, transform: `translateY(-50%) scale(${0.5 + 0.5 * p})` }} aria-hidden><IconReply /></span>}
      {dx < 0 && <span className={`swipe-icon right${p >= 1 ? ' ready' : ''}`} style={{ opacity: p, transform: `translateY(-50%) scale(${0.5 + 0.5 * p})` }} aria-hidden><IconPin size={16} filled={!pinnedNow} /></span>}
      <div className="swipe-body" style={dx ? { transform: `translateX(${dx}px)` } : undefined}>{children}</div>
    </div>
  )
}

/** Citation du message auquel on répond (dans la bulle, ou au-dessus de la zone de saisie) */
function Quote({ r, name, onClick }: { r: ReplyRef; name: string; onClick?: () => void }) {
  return <button type="button" className="reply-quote" onClick={onClick} style={{ ['--q' as string]: name === 'Toi' ? 'var(--primary)' : colorOf(name) }}>
    <b>{name}</b><span>{r.x}</span>
  </button>
}

/** Chargement : quelques bulles grises qui pulsent */
function ChatSkeleton() {
  return <div className="skeleton-chat" aria-label="Chargement…">
    {[62, 40, 75, 34, 55, 48].map((w, i) => <div key={i} className={`sk-bubble${i % 3 === 1 ? ' mine' : ''}`} style={{ width: `${w}%`, animationDelay: `${i * 80}ms` }} />)}
  </div>
}

/** Séparateur de jour : « Aujourd'hui », « Hier », « lundi 24 novembre » */
function dayLabel(iso: string) {
  const d = new Date(iso), t = new Date()
  const days = Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86400e3)
  if (days === 0) return "Aujourd'hui"
  if (days === 1) return 'Hier'
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== t.getFullYear() ? { year: 'numeric' } : {}) })
}

type Item = { key: string; m?: Message; p?: Pending; author: string | null; created_at: string }
/** Même auteur, à moins de 5 minutes d'écart : même bulle */
const follows = (prev: Item, it: Item) =>
  !!it.author && prev.author === it.author && Date.parse(it.created_at) - Date.parse(prev.created_at) < 5 * 60_000

/** Appui court sur un message : rangée de smileys + épingler, juste sous la bulle (les touches des 350 premières ms sont ignorées) */
function QuickBar({ mine, indent, picked, pinned, canPin, onReact, onPin, onMore, onAll }: {
  mine: boolean; indent: boolean; picked?: string; pinned: boolean; canPin: boolean
  onReact: (e: string) => void; onPin: () => void; onMore: () => void; onAll: () => void
}) {
  // smiley choisi hors des réactions rapides : affiché en premier pour pouvoir le retirer
  const list = picked && !EMOJIS.includes(picked) ? [picked, ...EMOJIS] : EMOJIS
  const [ready, setReady] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })  // message en bas de l'écran : la rangée reste visible
    const t = setTimeout(() => setReady(true), 350)
    return () => clearTimeout(t)
  }, [])
  return (
    <div ref={ref} className={`quick-bar${mine ? ' mine' : ''}${indent ? ' indent' : ''}`} style={ready ? undefined : { pointerEvents: 'none' }}>
      <div className="quick-emojis">
        {list.map((e) => <button key={e} className={`react-pick${picked === e ? ' on' : ''}`} onClick={() => onReact(e)} aria-label={`Réagir ${e}`}>{e}</button>)}
        <button className="react-pick more" onClick={onAll} aria-label="Tous les smileys"><IconSmilePlus size={24} /></button>
        <button className="react-pick more" onClick={onMore} aria-label="Plus d'options"><IconMore size={22} /></button>
      </div>
      {canPin && <button className="quick-pin" onClick={onPin}><IconPin size={16} filled={pinned} /> {pinned ? 'Désépingler' : 'Épingler'}</button>}
    </div>
  )
}

/** Petits avatars sous le dernier message lu par chacun (touche = qui et quand) */
function SeenRow({ who, onOpen }: { who: Member[]; onOpen: () => void }) {
  const MAX = 6
  const names = who.map((r) => r.profiles!.display_name)
  return (
    <button className="seen-row pop-in" onClick={onOpen} aria-label={`Vu par ${names.join(', ')}`}>
      {who.slice(0, MAX).map((r) => <span key={r.user_id} className="seen-av"><Avatar name={r.profiles!.display_name} url={r.profiles!.avatar_url} size={16} /></span>)}
      {who.length > MAX && <small>+{who.length - MAX}</small>}
    </button>
  )
}

type LineProps = {
  m: Message; plain: Plain | undefined; mine: boolean; names: Map<string, string>; onMenu: () => void; onPhoto: (p: PhotoRef) => void; last: boolean
  onTap: () => void; reactions: Reaction[]; me: string; onReactions: (emoji: string | null) => void
  replyName: (uid: string | null) => string; onJump: (key: string) => void; gone: (key: string) => boolean
  minute: number
}
/** Redessinée seulement si son message, son texte, ses réactions ou ses noms changent (pas à chaque action dans le chat).
 *  Les fonctions passées ne visent que ce message ou des setters stables : on ne les compare pas (onJump passe par une ref). */
const sameLine = (a: LineProps, b: LineProps) => a.m === b.m && a.mine === b.mine && a.last === b.last && a.me === b.me && a.names === b.names
  && (a.plain === b.plain || (!!a.plain && !!b.plain && a.plain.status === b.plain.status && a.plain.text === b.plain.text && a.plain.status === 'legacy'))
  && a.reactions.length === b.reactions.length && a.reactions.every((r, i) => r.user_id === b.reactions[i].user_id && r.emoji === b.reactions[i].emoji)
  && (!a.plain?.reply || a.gone(a.plain.reply.c) === b.gone(a.plain.reply.c))
  && (!isPinned(b.m) || a.minute === b.minute)
/** Une ligne d'une bulle = un message (appui long : épingler, supprimer…) ; petite coche quand il est arrivé */
const Line = memo(LineView, sameLine)
function LineView({ m, plain, mine, names, onMenu, onPhoto, last, onTap, reactions, me, onReactions, replyName, onJump, gone }: LineProps) {
  // appui court = réagir / épingler (sauf sur une photo, un sondage, un lien ou un bouton) ; appui long = toutes les options
  const press = useLongPress(onMenu, (e) => { if (!(e.target as HTMLElement).closest('button, a, input, .poll, .photo, .file-card, .react-chips')) onTap() })
  const pollEmoji = usePollEmoji(m.poll_id)  // logo du type de sondage dans « 📊 Sondage : … »
  const counts = new Map<string, { n: number; mine: boolean }>()
  for (const r of reactions) { const x = counts.get(r.emoji) ?? { n: 0, mine: false }; counts.set(r.emoji, { n: x.n + 1, mine: x.mine || r.user_id === me }) }
  const pinned = isPinned(m)
  const photo = plain?.photo
  if (m.deleted_at) return (
    <div className="line deleted"><div className="bubble-text"><i className="muted">🚫 {deletedLabel(m.media_kind)}{m.deleted_by && m.deleted_by !== m.author_id
      ? ` par ${m.deleted_by === me ? 'toi' : names.get(m.deleted_by) ?? 'un admin'}` : ''}</i>
      <span className="msg-meta">{hhmm(new Date(m.created_at))}</span></div></div>
  )
  return (
    <div className={`line${pinned ? ' pinned' : ''}${photo ? ' has-photo' : ''}`} tabIndex={0} {...press}>
      {plain?.reply && <Quote r={gone(plain.reply.c) ? { ...plain.reply, x: '🚫 Message supprimé' } : plain.reply} name={replyName(plain.reply.a)} onClick={() => onJump(plain.reply!.c)} />}
      {photo && <Photo photo={photo} onOpen={() => onPhoto(photo)} />}
      {plain?.file && <FileCard f={plain.file} />}
      {plain?.expired && <div className="bubble-text"><i className="muted">⌛ {m.media_kind === 'video' ? 'Vidéo expirée' : 'Photo expirée'}</i>{!plain.text && <span className="msg-meta">{hhmm(new Date(m.created_at))}</span>}</div>}
      {!(photo && !plain.text) && !(plain?.expired && !plain.text) && <div className="bubble-text">{!plain ? <i className="muted">🔒 Déchiffrement…</i>
        : plain.status === 'locked' ? <i className="muted">🔒 Message illisible : envoyé avant ton arrivée ou avec une ancienne phrase</i>
        : plain.status === 'invalid' ? <i className="muted">⚠️ Message altéré ou signature invalide</i>
        : renderMentions(m.poll_id ? withPollEmoji(plain.text, pollEmoji) : plain.text, names)}
        <span className="msg-meta">{hhmm(new Date(m.created_at))}
          {mine && last && <span className="tick" aria-label="Envoyé">✓</span>}</span></div>}
      {photo && !plain.text && <span className="msg-meta photo-meta">{hhmm(new Date(m.created_at))}
        {mine && last && <span className="tick" aria-label="Envoyé">✓</span>}</span>}
      {m.poll_id && <PollCard pollId={m.poll_id} compact />}
      {pinned && <div className="pin-until">{pinUntil(m.pinned_until)}</div>}
      {counts.size > 0 && <div className="react-chips">
        {[...counts].map(([e, x]) => <button key={e} className={`react-chip${x.mine ? ' mine' : ''}`} onClick={() => onReactions(counts.size > 1 ? e : null)} aria-label={`Voir qui a réagi ${e}`}>{e}{x.n > 1 && <small>{x.n}</small>}</button>)}
      </div>}
    </div>
  )
}

/** « Épinglé jusqu'à 18h00 (encore 3h) », « jusqu'au ven. 28 nov., 18h00 », ou « sans limite » */
function pinUntil(until: string | null) {
  if (!until) return 'Épinglé sans limite'
  const d = new Date(until)
  const today = d.toDateString() === new Date().toDateString()
  const when = today ? `à ${hhmm(d)}` : `au ${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}, ${hhmm(d)}`
  return `Épinglé jusqu'${when} (encore ${remaining(until)})`
}

/** Modif d'un pense-bête, d'un compte ou d'un sondage de la conv : petite carte centrée, touche = ouvre l'outil */
function Activity({ m, who, onOpen }: { m: Message; who: string; onOpen: () => void }) {
  const lines = (m.content ?? '').split('\n')
  return (
    <button className="activity" onClick={onOpen}>
      <span className="activity-head">
        {m.tool && <ToolIcon kind={TOOL_KIND[m.tool]} size={15} />}
        <b>{who}</b><span className="activity-tool">{m.tool_name}</span>
        <span className="msg-meta">{hhmm(new Date(m.created_at))}</span>
      </span>
      <span className="activity-lines">{lines.map((l, i) => <span key={i}>{l}</span>)}</span>
    </button>
  )
}

/** Met en évidence les @mentions connues et rend les liens cliquables */
function renderMentions(text: string, names: Map<string, string>) {
  const tokens = ['tous', ...names.values()].sort((a, b) => b.length - a.length).map(escapeRe)
  if (!tokens.length) return linkify(text)
  const re = new RegExp(`(@(?:${tokens.join('|')}))`, 'g')
  return text.split(re).map((part, i) => (i % 2 ? <span key={i} className="mention">{part}</span> : linkify(part, `l${i}-`)))
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function Composer({ convId, members, me, canMentionAll, reply, replyName, onCancelReply }: {
  convId: string; members: Member[]; me: string; canMentionAll: boolean
  reply: ReplyRef | null; replyName: string; onCancelReply: () => void
}) {
  // Brouillon gardé par conversation (survit à une mise à jour de l'appli ou à un changement de page)
  const [text, setText] = useState(() => readCache<string>(`draft:${convId}`, ''))
  useEffect(() => {
    const t = setTimeout(() => { try { if (text) writeCache(`draft:${convId}`, text); else localStorage.removeItem(`cache:draft:${convId}`) } catch { /* rien */ } }, 300)
    return () => clearTimeout(t)
  }, [text, convId])
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (reply) input.current?.focus() }, [reply])
  const others = useMemo(() => members.filter((m) => m.user_id !== me && m.profiles), [members, me])

  // Suggestions quand le mot sous le curseur commence par @ (n'importe où dans le message, même collé à un mot :
  // certains claviers Android ne mettent pas d'espace) ; caret = position du curseur
  const [caret, setCaret] = useState<number | null>(null)
  const before = text.slice(0, caret ?? text.length)
  const query = /@([^\s@]*)$/.exec(before)?.[1]
  const suggestions = query === undefined ? [] : [
    ...(canMentionAll && 'tous'.startsWith(query.toLowerCase()) ? [{ id: '*', name: 'tous' }] : []),
    ...others.map((m) => ({ id: m.user_id, name: m.profiles!.display_name }))
      .filter((s) => s.name.toLowerCase().startsWith(query.toLowerCase())),
  ]

  const pick = (name: string) => {
    const at = before.replace(/@([^\s@]*)$/, `@${name} `)
    setText(at + text.slice(before.length))
    setCaret(at.length)
    requestAnimationFrame(() => { const el = input.current; if (el) { el.focus(); el.setSelectionRange(at.length, at.length) } })
  }

  const [file, setFile] = useState<Blob | null>(null)
  const [attach, setAttach] = useState<Attach | null>(null)
  const pickFile = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setFile(f) }
  // Galerie : une seule photo = éditeur (dessin, texte) ; plusieurs photos ou une vidéo = feuille d'envoi
  const pickMedia = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fs = [...(e.target.files ?? [])].slice(0, 30); e.target.value = ''
    if (fs.length === 1 && !isVideoFile(fs[0])) setFile(fs[0])
    else if (fs.length) setAttach({ kind: 'media', files: fs })
  }
  const pickDoc = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setAttach({ kind: 'file', files: [f] }) }
  const mentionsOf = (t: string) => ({ mentions: others.filter((m) => t.includes(`@${m.profiles!.display_name}`)).map((m) => m.user_id), mention_all: canMentionAll && /(^|\s)@tous\b/.test(t) })
  // Chaque photo / vidéo / fichier = un message (chiffré puis envoyé) ; la légende va dans le message s'il n'y en a
  // qu'un, sinon dans un message texte à la suite (les photos restent groupées en grille)
  const sendAttach = async (a: Attach, caption: string, progress: (i: number, pct?: number) => void) => {
    const one = a.files.length === 1
    let first = true
    for (const [i, f] of a.files.entries()) {
      progress(i)
      const client_id = crypto.randomUUID()
      const text = one ? caption : ''
      const base = { conversation_id: convId, author_id: me, content: text, ...mentionsOf(text), client_id, ...(first && reply ? { reply } : {}) }
      try {
        if (a.kind === 'file') queueMessage({ ...base, file: await uploadChatFile(convId, client_id, f) })
        else if (isVideoFile(f)) queueMessage({ ...base, photo: await uploadVideo(convId, client_id, f, (p) => progress(i, p)) })
        else queueMessage({ ...base, photo: await uploadPhoto(convId, client_id, await orientedPhoto(f)) })
        first = false
      } catch (e) { notify(`${a.files.length > 1 ? `${f.name} : ` : ''}${errMsg(e)}`) }
    }
    if (!one && caption.trim() && !first) queueMessage({ conversation_id: convId, author_id: me, content: caption.trim(), ...mentionsOf(caption) })
    if (!first) onCancelReply()
    setAttach(null)
  }
  // Photo : chiffrée puis envoyée tout de suite dans Storage ; le message (avec sa clé) suit le chemin habituel
  const sendPhoto = async (canvas: HTMLCanvasElement, caption: string) => {
    const client_id = crypto.randomUUID()
    const photo = await uploadPhoto(convId, client_id, canvas)
    const mentions = others.filter((m) => caption.includes(`@${m.profiles!.display_name}`)).map((m) => m.user_id)
    queueMessage({ conversation_id: convId, author_id: me, content: caption, mentions, mention_all: canMentionAll && /(^|\s)@tous\b/.test(caption), photo, client_id, ...(reply ? { reply } : {}) })
    setFile(null); onCancelReply()
  }

  const send = async () => {
    const content = text.trim()
    if (!content) return
    const mentions = others.filter((m) => content.includes(`@${m.profiles!.display_name}`)).map((m) => m.user_id)
    // Le message part dans la file d'attente : envoyé tout de suite, ou au retour du réseau
    queueMessage({ conversation_id: convId, author_id: me, content, mentions, mention_all: canMentionAll && /(^|\s)@tous\b/.test(content), ...(reply ? { reply } : {}) })
    setText(''); onCancelReply()
    try { localStorage.removeItem(`cache:draft:${convId}`) } catch { /* rien */ }
    input.current?.focus()
  }

  // Appui long sur Envoyer : programmer l'envoi (chiffré maintenant, envoyé par le serveur à l'heure dite)
  const [scheduling, setScheduling] = useState(false)
  const sendPress = useLongPress(() => { if (text.trim()) setScheduling(true) }, () => send())
  const schedule = async (at: Date) => {
    const content = text.trim()
    if (!content) return
    try {
      await scheduleMessage({ conversation_id: convId, author_id: me, content, ...mentionsOf(content), ...(reply ? { reply } : {}) }, at)
    } catch (e) { return notify(errMsg(e)) }
    setScheduling(false); setText(''); onCancelReply()
    try { localStorage.removeItem(`cache:draft:${convId}`) } catch { /* rien */ }
    scheduled.reload()
  }
  const scheduled = useScheduled(convId)
  const [schedOpen, setSchedOpen] = useState(false)

  return (
    <div className="composer-wrap">
      {scheduled.list.length > 0 && <button className="sched-bar pop-in" onClick={() => setSchedOpen(true)}>
        <IconClock size={16} /><span>{scheduled.list.length > 1 ? `${scheduled.list.length} messages programmés` : 'Message programmé'} · {whenLabel(scheduled.list[0].send_at)}</span>
      </button>}
      <ScheduleSheet open={scheduling} onClose={() => setScheduling(false)} preview={text.trim()} onPick={schedule} />
      <ScheduledList open={schedOpen} onClose={() => setSchedOpen(false)} list={scheduled.list} names={new Map(members.map((m) => [m.user_id, m.profiles?.display_name ?? '?']))} />
      {suggestions.length > 0 && (
        <div className="suggestions">
          {suggestions.map((s) => (
            <button key={s.id} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s.name)}>
              {s.id === '*' ? <b>@tous</b> : <><Avatar name={s.name} size={24} /> {s.name}</>}
            </button>
          ))}
        </div>
      )}
      {reply && <div className="reply-bar pop-in">
        <IconReply size={18} /><Quote r={reply} name={replyName} />
        <button className="icon-btn" onClick={onCancelReply} aria-label="Annuler la réponse"><IconClose size={18} /></button>
      </div>}
      {file && <PhotoEditor file={file} onCancel={() => setFile(null)} onSend={sendPhoto} />}
      <AttachSheet attach={attach} onClose={() => setAttach(null)} onSend={sendAttach} />
      <div className="composer">
        {!text && <>
          <label className="icon-btn composer-media" aria-label="Prendre une photo"><IconCamera />
            <input type="file" accept="image/*" capture="environment" hidden onChange={pickFile} /></label>
          <label className="icon-btn composer-media" aria-label="Choisir des photos ou une vidéo"><IconImage />
            <input type="file" accept="image/*,video/*" multiple hidden onChange={pickMedia} /></label>
          {/* aucun type image dans accept : sinon Chrome Android propose d'abord appareil photo / galerie au lieu de « Fichiers » */}
          <label className="icon-btn composer-media" aria-label="Joindre un fichier (PDF, billet…)"><IconClip size={22} />
            <input type="file" accept="application/pdf,.pdf,application/vnd.apple.pkpass,.pkpass,text/plain,.txt" hidden onChange={pickDoc} /></label>
        </>}
        <textarea ref={input} rows={1} placeholder="Message…" value={text}
          onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart) }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) { e.preventDefault(); send() } }} />
        <button className="send" {...sendPress} onPointerDown={(e) => { e.preventDefault(); sendPress.onPointerDown(e) }} onMouseDown={(e) => e.preventDefault()}
          disabled={!text.trim()} aria-label="Envoyer (appui long : programmer)"><IconSend /></button>
      </div>
    </div>
  )
}

/** Mes messages programmés dans la conv : envoyer maintenant, changer l'heure, supprimer */
function ScheduledList({ open, onClose, list, names }: { open: boolean; onClose: () => void; list: Scheduled[]; names: Map<string, string> }) {
  const plainOf = useDecrypted(list)
  const [moving, setMoving] = useState<Scheduled | null>(null)
  useEffect(() => { if (open && !list.length) onClose() }, [open, list.length, onClose])
  const run = async (fn: () => Promise<unknown>) => { try { await fn() } catch (e) { notify(errMsg(e)) } }
  return <>
    <Sheet open={open && !moving} onClose={onClose} title="Messages programmés">
      <div className="sched-list">
        {list.map((s) => {
          const p = plainOf(s)
          return <div key={s.id} className="sched-item">
            <div className="sched-when"><IconClock size={15} /> {whenLabel(s.send_at)}</div>
            <div className="sched-text">{!p ? '🔒 Déchiffrement…' : p.text ? renderMentions(p.text, names) : '…'}</div>
            <div className="sched-actions">
              <button onClick={() => run(() => sendScheduledNow(s))}><IconSend size={16} /> Envoyer</button>
              <button onClick={() => setMoving(s)}><IconClock size={16} /> Heure</button>
              <button className="danger" onClick={async () => { if (await ask('Supprimer ce message programmé ?')) run(() => cancelScheduled(s)) }}><IconTrash size={16} /></button>
            </div>
          </div>
        })}
      </div>
    </Sheet>
    <ScheduleSheet open={!!moving} onClose={() => setMoving(null)} action="Déplacer" initial={moving?.send_at}
      preview={moving ? plainOf(moving)?.text : undefined}
      onPick={async (d) => { if (moving) await run(() => rescheduleMessage(moving, d)); setMoving(null) }} />
  </>
}

/** Message en cours d'envoi : affiché tout de suite comme les autres (fondu doux). L'état « en attente de réseau »
 *  n'apparaît que hors ligne ou si l'envoi traîne plus de 2 secondes ; en cas d'échec, Réessayer / Supprimer. */
function PendingLine({ p, replyName }: { p: Pending; replyName: (uid: string | null) => string }) {
  const [slow, setSlow] = useState(() => !navigator.onLine || Date.now() - Date.parse(p.created_at) > 2000)
  useEffect(() => {
    if (slow) return
    const t = setTimeout(() => setSlow(true), Math.max(0, 2000 - (Date.now() - Date.parse(p.created_at))))
    return () => clearTimeout(t)
  }, [slow, p.created_at])
  return (
    <div className={`line new${p.failed ? ' failed' : slow ? ' slow' : ''}`}>
      {p.reply && <Quote r={p.reply} name={replyName(p.reply.a)} />}
      {p.photo && <Photo photo={p.photo} />}
      {p.file && <FileCard f={p.file} />}
      {/* même mise en page que le message envoyé (heure + coche grisée) : rien ne bouge quand il arrive */}
      {p.content && <div className="bubble-text">{linkify(p.content)}<span className="msg-meta">{hhmm(new Date(p.created_at))}<span className="tick wait" aria-label="Envoi…">✓</span></span></div>}
      {p.failed ? <>
        <div className="line-status">⚠️ Non envoyé</div>
        <div className="pending-actions">
          <button onClick={() => retryPending(p.client_id)}>Réessayer</button>
          <button onClick={() => dropPending(p.client_id)}>Supprimer</button>
        </div>
      </> : slow && <div className="line-status"><span className="spinner" aria-hidden /> En attente de réseau</div>}
    </div>
  )
}
