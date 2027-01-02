import { KeyChangeBar } from '../components/SafetyCode'
import { HeaderMenu } from '../components/HeaderMenu'
import { BackButton } from '../components/BackButton'
import { ask, notify } from '../components/Dialog'
import { clearNotifs, onBackOnScreen, onScreen } from '../lib/push'
import { readConvBadge } from '../lib/myConversations'
import { useBackClose } from '../lib/backClose'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { supabase, errMsg, isPinned, type Member, type Message, liveChannel, onResubscribe } from '../lib/supabase'
import { useAuth, useMe } from '../lib/auth'
import { cancelPending, hiddenPending, pendingParts, queueMessage, readCache, writeCache, useOnResume, usePending, onSent } from '../lib/network'
import { joinParts, partIndex } from '../lib/longText'
import { useConversation } from '../lib/conversation'
import { fileLabel } from '../lib/format'
import { Screen } from '../components/Layout'
import { Avatar } from '../components/Avatar'
import { colorOf } from '../lib/avatarColor'
import { IconCheck, IconClose, IconFilter, IconPin, IconPoll, IconImage, IconChat, IconArrowDown, IconArrowUp, IconClip, IconMic } from '../components/Icons'
import { Sheet } from '../components/Sheet'
import { MessageMenu } from '../components/MessageMenu'
import { EmojiPicker } from '../components/EmojiPicker'
import { Lightbox } from '../components/Photo'
import { downloadPhoto, downloadPhotosZip, saveChatFile, type PhotoRef } from '../lib/media'
import { isHiddenSnap, loadSeen, useSnapVersion } from '../lib/snaps'
import { useTyping, typingLabel } from '../lib/typing'
import { SnapViewer, type Snap } from '../components/SnapViewer'
import { useDecrypted, decryptRows, shareHistory, type ReplyRef } from '../lib/e2ee'
import { EmptyState } from '../components/EmptyState'
import { pollEmojiOf, withPollEmoji } from '../lib/polls'
import { eventWhen, repeatLabel } from '../lib/tools'
import { TOOL_PATH, type Reaction, Line, Activity, SeenRow, QuickBar, PendingLine, EMOJIS } from './chat/Line'
import { LongReader } from './chat/LongText'
import { Composer } from './chat/Composer'
import { withLiveTodo } from '../lib/todoLive'
import { isEventCreation, useChatEvents, dispoOf, DispoLines, DispoBar, HoursSheet, saveReply } from '../components/EventDispo'
import { spanLabel, toMin } from '../lib/dispo'
import { isPhotoMsg, PhotoGrid } from './chat/Media'
import { follows, isBarePhoto, sameAlbum, seenAfterAlbums, segsOf, type Item } from './chat/album'
import { joinHistory, touches } from './chat/history'
import { keepBig, MenuPreview, Fold, SwipeRow, ChatSkeleton, dayLabel } from './chat/parts'
/** Critères combinables : des types (épinglés, sondages, photos, fichiers) OU entre eux, ET des auteurs (OU entre eux) */
type Kind = 'pinned' | 'polls' | 'photos' | 'voices' | 'files'
type Filter = { kinds: Kind[]; authors: string[] }
const NO_FILTER: Filter = { kinds: [], authors: [] }
const flip = <T,>(xs: T[], x: T) => xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]
/** Messages dessinés d'un coup (puis +PAGE en remontant) ; messages demandés au serveur par paquet */
const PAGE = 50
const FETCH = 100

/** Un écran neuf par conversation : ouverte depuis une autre (notif), la nouvelle montrait un instant, voire mélangeait, les messages de l'ancienne */
export default function ChatPage() {
  const { id = '' } = useParams()
  return <Chat key={id} id={id} />
}

function Chat({ id }: { id: string }) {
  const backTo = (useLocation().state as { from?: string } | null)?.from ?? '/'
  const me = useMe()
  const { profile } = useAuth()
  const nav = useNavigate()
  const c = useConversation(id, me)
  const [seenSheet, setSeenSheet] = useState<Member[] | null>(null)
  const [reactsFor, setReactsFor] = useState<number[] | null>(null)  // un message, ou toutes les photos d'un album
  const [reactTab, setReactTab] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>(() => readCache<Message[]>(`msgs:${id}`, []))
  const chatEvents = useChatEvents(id, messages)
  const [hoursFor, setHoursFor] = useState<string | null>(null)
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
  // long message ouvert en entier (clé du message, ce qui en était déjà lisible dans la bulle)
  const [reading, setReading] = useState<{ key: string; read: number; top: boolean } | null>(null)
  const [viewPhoto, setViewPhoto] = useState<PhotoRef | null>(null)
  // photos / vidéos des autres pas encore ouvertes : cachées (vignette « à voir ») jusqu'à leur ouverture
  const [snaps, setSnaps] = useState<Snap[] | null>(null)
  const snapV = useSnapVersion()
  useEffect(() => { loadSeen(id) }, [id])
  useOnResume(useCallback(() => { loadSeen(id) }, [id]))
  const [minute, tick] = useState(0)
  const bottom = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLDivElement>(null)
  // Seuls les PAGE derniers messages sont dessinés ; on en ajoute en remontant (et on en charge d'autres du serveur)
  const [limit, setLimit] = useState(PAGE)
  const [hasMore, setHasMore] = useState(true)
  const [pinIndex, setPinIndex] = useState<{ key: string, at: string }[]>([])
  // Déchiffrés d'abord : ceux à l'écran ; les autres juste après, sans bloquer l'ouverture
  const winRows = useMemo(() => messages.slice(-(limit + 20)), [messages, limit])
  const plainOf = useDecrypted(winRows)
  const typing = useTyping(id, me, profile?.display_name ?? '')
  // Photos / vidéos cachées des autres pas encore ouvertes (toute la conv, pas seulement la fenêtre dessinée)
  const snapRows = useMemo(() => { const h = c.mine?.hidden_at; return messages.filter((m) => isHiddenSnap(m, me) && (!h || m.created_at > h)) },
    [messages, me, snapV, c.mine?.hidden_at])  // eslint-disable-line react-hooks/exhaustive-deps
  const plainSnap = useDecrypted(snapRows)
  useEffect(() => {
    if (messages.length <= winRows.length) return
    let alive = true
    const t = window.setTimeout(() => { decryptRows(messages).then(() => { if (alive) tick((x) => x + 1) }).catch(() => {}) }, 400)
    return () => { alive = false; clearTimeout(t) }
  }, [messages, winRows])
  const [loaded, setLoaded] = useState(() => messages.length > 0)
  // copie du téléphone (hors ligne, réouverture) : tient compte aussi des messages reçus en direct, pas seulement du chargement
  const [fresh, setFresh] = useState(false)
  useEffect(() => { if (fresh) writeCache(`msgs:${id}`, messages.slice(-100)) }, [fresh, id, messages])
  // réponse en cours (glisser un message vers la droite)
  const [reply, setReply] = useState<ReplyRef | null>(null)
  useEffect(() => setReply(null), [id])
  // groupe avec historique partagé : je donne aux nouveaux les clés que j'ai (rien à faire sinon)
  const shareOn = !!c.conv?.share_history
  useEffect(() => { if (shareOn) shareHistory(id) }, [id, shareOn, c.members.length])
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
  // Bouton en bas à gauche : remonte au message épinglé situé au-dessus de l'écran (le plus proche), puis au précédent, etc.
  const pinnedKeys = useRef<string[]>([])
  const [pinAbove, setPinAbove] = useState(false)
  // dernier épinglé atteint par le bouton : tant qu'il est à l'écran, l'appui suivant va à celui d'avant
  // (même s'il est grand ou collé en haut, où « au-dessus de l'écran » ne marche pas)
  const lastPin = useRef<string | null>(null)
  const pinTarget = () => {
    const el = bottom.current?.closest('.content') as HTMLElement | null
    if (!el) return null
    const box = el.getBoundingClientRect()
    const keys = pinnedKeys.current
    const nodeOf = (k: string) => document.querySelector<HTMLElement>(`[data-key="${CSS.escape(k)}"]`)
    const cur = lastPin.current && keys.indexOf(lastPin.current)
    if (lastPin.current && typeof cur === 'number' && cur >= 0) {
      const r = nodeOf(lastPin.current)?.getBoundingClientRect()
      if (r && r.bottom > box.top && r.top < box.bottom) return keys[cur - 1] ?? null
    }
    for (let i = keys.length - 1; i >= 0; i--) {
      const node = nodeOf(keys[i])
      // pas dessiné = plus ancien que la fenêtre affichée, donc au-dessus
      if (!node || node.getBoundingClientRect().top < box.top + 8) return keys[i]
    }
    return null
  }
  const checkPinRef = useRef(() => {}); checkPinRef.current = () => setPinAbove(!!pinTarget())
  useEffect(() => {
    const el = bottom.current?.closest('.content') as HTMLElement | null
    if (!el) return
    let raf = 0
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => checkPinRef.current()) }
    el.addEventListener('scroll', on, { passive: true })
    return () => { el.removeEventListener('scroll', on); cancelAnimationFrame(raf) }
  }, [])
  useEffect(() => { checkPinRef.current() })

  // Lu jusqu'à la date (serveur) du dernier message affiché : sert au compteur de non-lus ET aux « vus » des autres.
  // Seulement appli au premier plan, et jamais en arrière (autre appareil plus avancé).
  const readUpTo = useRef(0)
  const myReadRef = useRef<string | undefined>(undefined)
  useEffect(() => { readUpTo.current = 0 }, [id])
  const markRead = useCallback((at?: string) => {
    if (!onScreen()) return
    const last = at ?? msgsRef.current[msgsRef.current.length - 1]?.created_at
    if (!last) return
    // notifs de la conv effacées, et celles de ces messages arrivées en retard (veille) ne s'afficheront pas
    clearNotifs(`/c/${id}`, last)
    const t = Date.parse(last)
    if (t <= readUpTo.current || t <= Date.parse(myReadRef.current ?? '')) return
    readUpTo.current = t
    readConvBadge(id)
    supabase.from('members').update({ last_read_at: last }).eq('conversation_id', id).eq('user_id', me).then()
  }, [id, me])
  useEffect(() => onBackOnScreen(() => markRead()), [markRead])

  // Chargement (et rechargement au retour du réseau, pour rattraper les messages manqués)
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('messages').select('*').eq('conversation_id', id)
      .order('created_at', { ascending: false }).limit(FETCH)
    if (error) return
    const ms = (data as Message[]).reverse()
    // les plus anciens déjà chargés (en remontant) sont gardés
    setMessages((prev) => joinHistory(prev, ms, FETCH))
    setHasMore((h) => ms.length < FETCH ? false : h || !touches(msgsRef.current, ms))
    setLoaded(true); setFresh(true)
    // épinglés plus anciens que la fenêtre chargée : juste leur date, pour le bouton ↑📌
    const pins = await supabase.from('messages').select('id, client_id, created_at, pinned_at, pinned_until').eq('conversation_id', id)
      .not('pinned_at', 'is', null).is('deleted_at', null).order('created_at')
    if (!pins.error) setPinIndex((pins.data as Message[]).filter((m) => isPinned(m)).map((m) => ({ key: m.client_id ?? `m${m.id}`, at: m.created_at })))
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
  // remonte d'un coup jusqu'à `at` (épinglé ancien), puis on y saute
  const pendingPin = useRef<string | null>(null)
  const loadUntil = useCallback(async (at: string, key: string) => {
    const oldest = msgsRef.current[0]?.created_at
    if (fetchingOlder.current || !oldest) return
    fetchingOlder.current = true
    try {
      // du plus récent au plus ancien, par paquets : le serveur ne renvoie jamais plus de 1000 lignes à la fois,
      // et un paquet manquant laisserait un trou dans l'historique
      const ms: Message[] = []
      for (let before = oldest; ;) {
        const { data, error } = await supabase.from('messages').select('*').eq('conversation_id', id)
          .gte('created_at', at).lt('created_at', before).order('created_at', { ascending: false }).limit(500)
        if (error) return notify(errMsg(error))
        const part = (data as Message[]).reverse()
        ms.unshift(...part)
        if (part.length < 500) break
        before = part[0].created_at
      }
      pendingPin.current = key
      if (ms.length) { keepScroll(); setMessages((prev) => [...ms.filter((m) => !prev.some((x) => x.id === m.id)), ...prev]) }
    } finally { fetchingOlder.current = false }
  }, [id])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = pendingPin.current
    if (!k || !messages.some((m) => (m.client_id ?? `m${m.id}`) === k)) return
    pendingPin.current = null
    jumpRef.current(k)
  }, [messages])
  useOnResume(load)
  const loadReactions = useCallback(async () => {
    const { data, error } = await supabase.from('message_reactions').select('message_id, user_id, emoji, messages!inner(conversation_id)').eq('messages.conversation_id', id)
      .order('message_id', { ascending: false })  // 1000 au plus : les réactions récentes d'abord
    if (!error && data) setReactions((data as unknown as Reaction[]).map(({ message_id, user_id, emoji }) => ({ message_id, user_id, emoji })))
  }, [id])
  useEffect(() => {
    loadReactions()
    let t = 0
    const soon = () => { clearTimeout(t); t = window.setTimeout(loadReactions, 250) }
    const ch = liveChannel(`reacts-${id}`).on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, soon).subscribe(onResubscribe(soon))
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
      .subscribe(onResubscribe(load))
    const off = onSent((m) => { if (m.conversation_id === id) setMessages((ms) => ms.some((x) => x.id === m.id) ? ms : [...ms, m]) })
    // rafraîchit les durées d'épinglage restantes
    const t = window.setInterval(() => tick((x) => x + 1), 60e3)
    return () => { supabase.removeChannel(ch); window.clearInterval(t); off() }
  }, [id, markRead, load])

  // un vocal part comme un fichier (le serveur ne voit pas la différence) : seul le contenu déchiffré les distingue
  const isVoice = (m: Message) => m.media_kind === 'file' && !!plainOf(m)?.file?.a
  const isFile = (m: Message) => m.media_kind === 'file' && !isVoice(m)
  const keepMsg = (m: Message) => (!filter.kinds.length || filter.kinds.some((k) => k === 'pinned' ? isPinned(m) : k === 'polls' ? !!m.poll_id : k === 'photos' ? isPhotoMsg(m) : k === 'voices' ? isVoice(m) : isFile(m)))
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

  // conversation supprimée puis revenue (nouveau message) : l'ancien historique reste effacé pour moi
  const hiddenAt = c.mine?.hidden_at ?? null
  // Outils : seules leur création et leur suppression (tool_new, tool-created.sql) s'affichent. Les modifs ne servent
  // qu'aux notifs du téléphone (fonction push).
  // Message trop long enregistré en morceaux : seul le premier s'affiche, les autres sont lus dans la même pop-up
  const parts = new Map<string, Map<number, { m?: Message; text: string }>>()
  const addPart = (pl: { text: string; part?: { g: string; i: number } } | undefined, m?: Message) => {
    if (!pl?.part) return
    const all = parts.get(pl.part.g) ?? new Map<number, { m?: Message; text: string }>()
    if (!all.has(pl.part.i)) all.set(pl.part.i, { m, text: pl.text })
    parts.set(pl.part.g, all)
  }
  winRows.forEach((m) => addPart(plainOf(m), m))
  waiting.forEach((p) => addPart({ text: p.content, part: p.part }))
  const isNextPart = (m: Message) => {
    const part = plainOf(m)?.part
    if (!part) return partIndex(m.client_id) > 1  // pas encore déchiffré, illisible ou supprimé
    // premier morceau introuvable alors que tout l'historique est chargé : celui-ci s'affiche comme un message normal
    return part.i > 1 && (parts.get(part.g)?.has(1) || hasMore || messages.length > winRows.length)
  }
  /** Texte entier (tous les morceaux à la suite) ; `missing` : il en manque */
  const fullText = (pl: { text: string; part?: { g: string; i: number; n: number } }) => {
    const all = pl.part?.i === 1 ? parts.get(pl.part.g) : undefined
    if (!all) return { text: pl.text, missing: false }
    const texts: string[] = []
    for (let i = 1; all.has(i); i++) texts.push(all.get(i)!.text)
    return { text: joinParts(texts), missing: texts.length < pl.part!.n }
  }
  const visible = messages.filter((m) => (!hiddenAt || m.created_at > hiddenAt) && !isNextPart(m) && (m.kind !== 'activity' || m.tool_new))
  // fenêtre dessinée : les `limit` derniers (tout, quand un filtre est actif)
  const shown = active ? visible : visible.slice(-limit)
  const oldestAt = messages[0]?.created_at ?? ''
  const olderPins = pinIndex.filter((p) => p.at < oldestAt && (!hiddenAt || p.at > hiddenAt))
  pinnedKeys.current = active ? [] : [...olderPins.map((p) => p.key), ...visible.filter((m) => isPinned(m) && !m.deleted_at && !isHiddenSnap(m, me)).map((m) => m.client_id ?? `m${m.id}`)]
  const goPin = () => {
    const k = pinTarget()
    if (!k) return
    lastPin.current = k
    const old = olderPins.find((p) => p.key === k)
    if (old) loadUntil(old.at, k); else jump(k)
  }
  const moreAbove = !active && (visible.length > limit || hasMore)
  canGrow.current = moreAbove
  growRef.current = () => {
    if (visible.length > limit) { keepScroll(); setLimit((l) => l + PAGE) }
    if (visible.length <= limit + PAGE && hasMore) loadOlder().then(() => { keepScroll(); setLimit((l) => l + PAGE) })
  }
  myReadRef.current = c.mine?.last_read_at
  // Vus (comme Insta) : chaque membre est placé sous le dernier message qu'il a lu. Rien sous ses propres messages
  // (il les a forcément vus) ; masqué quand un filtre est actif.
  const seenRaw = new Map<number, Member[]>()
  if (!active) for (const r of c.members) {
    if (r.user_id === me || !r.profiles || !r.last_read_at) continue
    const t = Date.parse(r.last_read_at)
    let target: Message | undefined
    for (let i = shown.length - 1; i >= 0; i--) if (shown[i].author_id === r.user_id || Date.parse(shown[i].created_at) <= t) { target = shown[i]; break }
    if (!target || target.author_id === r.user_id) continue
    seenRaw.set(target.id, [...(seenRaw.get(target.id) ?? []), r])
  }
  // Messages + envois en cours, puis regroupés : même auteur à moins de 5 min = une seule bulle.
  // Clé = client_id quand il existe : l'envoi en cours devient le message reçu sans rien redessiner.
  const items: Item[] = [
    ...shown.filter((m) => !isHiddenSnap(m, me)).map((m) => ({ key: m.client_id ?? `m${m.id}`, m, author: m.author_id, created_at: m.created_at })),
    ...waiting.filter((p) => !hiddenPending(p, waiting)).map((p) => ({ key: p.client_id, p, author: p.author_id, created_at: p.created_at })),
  ]
  const bare = (it: Item) => isBarePhoto(it, it.m && plainOf(it.m))
  const seenBy = seenAfterAlbums(items, seenRaw, bare)
  const seenRow = (m: Message | undefined) => {
    const who = m && seenBy.get(m.id)
    return who && <SeenRow key={`seen-${m.id}`} who={who} onOpen={() => setSeenSheet(who)} />
  }
  const groups: Item[][] = []
  items.forEach((it, i) => {
    const prev = items[i - 1]
    // un sondage ou un message épinglé a sa propre bulle (jaune pour l'épinglé)
    const alone = (x: Item) => !!x.m && (!!x.m.poll_id || isPinned(x.m) || x.m.kind === 'activity' || x.m.kind === 'member')
    // un « vu » sous un message coupe la bulle à cet endroit
    // (sauf au milieu d'un album : seules les photos en cours d'envoi peuvent encore suivre un « vu »)
    const album = !!prev && sameAlbum(prev, it, bare)
    if (prev && (album || follows(prev, it)) && !alone(prev) && !alone(it) && (album || !(prev.m && seenBy.has(prev.m.id)))) groups[groups.length - 1].push(it)
    else groups.push([it])
  })
  const livePlain = (m: Message) => { const p = plainOf(m); return p && withLiveTodo(p, m.created_at) }  // rappel « reste à prendre » : texte à jour
  const selPlain = selected && livePlain(selected)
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
    const pl = livePlain(m)
    const x = pl?.text ? (m.poll_id ? withPollEmoji(pl.text, pollEmojiOf(m.poll_id)) : pl.text).slice(0, 140) : pl?.photo ? (pl.photo.v ? '🎬 Vidéo' : '📷 Photo') : pl?.file ? fileLabel(pl.file) : m.poll_id ? `${pollEmojiOf(m.poll_id)} Sondage` : '…'
    setReply({ c: m.client_id ?? `m${m.id}`, a: m.author_id, x })
  }
  // toucher la citation : on remonte au message d'origine (s'il est chargé)
  jumpRef.current = (key: string) => jump(key)
  const jump = (key: string) => {
    const el = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
    if (!el) {
      const i = visible.findIndex((m) => (m.client_id ?? `m${m.id}`) === key)
      if (i < 0 || active) return notify('Message trop ancien : il n\'est plus affiché.')
      pendingJump.current = key
      keepScroll(); setLimit(Math.max(limit, visible.length - i + 5))
      return
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash')
  }
  // messages supprimés : leur citation dans une réponse est masquée aussi
  const goneKeys = new Set(messages.filter((m) => m.deleted_at).map((m) => m.client_id ?? `m${m.id}`))
  const whoName = (uid: string | null) => uid === me ? 'Toi' : names.get(uid ?? '') ?? 'Ancien membre'
  // carte d'un événement créé dans la conv : ✓ / ✗ / ?, barre des heures (chacun ses heures), ma réponse
  const eventCard = (ev: string) => {
    const flex = chatEvents.flexOf(ev)
    const e = chatEvents.eventOf(ev)
    const people = chatEvents.guestsOf(ev)?.map((p) => ({ id: p.id, name: p.display_name, avatar: p.avatar_url }))
      ?? c.members.map((m) => ({ id: m.user_id, name: m.profiles?.display_name ?? '?', avatar: m.profiles?.avatar_url }))
    const d = dispoOf(ev, chatEvents.replies, people, me)
    const mine = chatEvents.replies.find((r) => r.event_id === ev && r.user_id === me)
    return {
      // titre, date et lieu actuels (l'événement a pu changer depuis sa création)
      title: e?.title,
      line: e?.day && `📅 ${[eventWhen(e.day, e.at_time, undefined, e.end_day), e.place, repeatLabel(e)].filter(Boolean).join(' · ')}`,
      body: <div className="event-dispo">
        {flex && <DispoBar yes={d.yes} />}
        <DispoLines d={d} flex={flex} />
      </div>,
      foot: <button type="button" className="dispo-me" onClick={(e) => { e.stopPropagation(); setHoursFor(ev) }}>
        {!mine ? 'Je viens ?' : !mine.going ? 'Moi : ✗ ✎' : flex && (mine.from_time || mine.to_time) ? `Moi : ${spanLabel(toMin(mine.from_time), toMin(mine.to_time))} ✎` : 'Moi : ✓ ✎'}
      </button>,
    }
  }
  const kindLabel = { pinned: <><IconPin size={14} filled /> Épinglés</>, polls: <><IconPoll size={14} /> Sondages</>, photos: <><IconImage size={14} /> Photos</>, voices: <><IconMic size={14} /> Vocaux</>, files: <><IconClip size={14} /> Fichiers</> }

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
  const snapOf = (m: Message): Snap[] => { const p = plainSnap(m) ?? plainOf(m); return p?.photo ? [{ id: m.id, photo: p.photo, at: m.created_at, text: p.text || undefined, who: whoName(m.author_id) }] : [] }

  return (
    <Screen className="chat-screen" header={<>
      <BackButton to={backTo} />
      <Link to={`/c/${id}/settings`} className="chat-title">
        <Avatar name={c.title} url={c.conv?.is_group ? c.conv.avatar_url : c.other?.avatar_url} size={38} group={c.members.length > 2} />
        <span className="chat-title-text"><span>{c.title}</span>
          <small>{c.conv?.is_group ? `${c.members.length} membres` : 'Infos de la discussion'}</small></span>
      </Link>
      <HeaderMenu convId={id} />
      {pinAbove && !active && <button className="pin-up pop-in" onClick={goPin} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}
        aria-label="Remonter au message épinglé précédent"><IconArrowUp size={18} /><IconPin size={14} filled /></button>}
      <button className={`icon-btn chat-filter${active ? ' on' : ''}`} onClick={() => setFilterOpen(true)}
        aria-label={hiddenNew ? `Filtrer les messages (${hiddenNew} nouveaux masqués)` : 'Filtrer les messages'}><IconFilter filled={active} />
        {hiddenNew > 0 && <span className="filter-dot fade-in">{hiddenNew > 3 ? '+' : hiddenNew}</span>}</button>
    </>} footer={!active && c.mine && <div className="chat-foot">
      <KeyChangeBar members={c.members} me={me} />
      {snapRows.length > 0 && <button className="snap-float pop-in" onClick={() => setSnaps(snapRows.flatMap(snapOf))}
        aria-label={`Voir ${snapRows.length} photo${snapRows.length > 1 ? 's' : ''} cachée${snapRows.length > 1 ? 's' : ''}`}>
        <IconImage size={18} />{snapRows.length > 99 ? '99+' : snapRows.length} à voir</button>}
      {!atBottom && <button className="scroll-down pop-in" onClick={toBottom} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} aria-label={unseen ? `${unseen} nouveaux messages` : 'Aller en bas'}>
        <IconArrowDown />{unseen > 0 && <span className="scroll-badge">{unseen > 99 ? '99+' : unseen}</span>}</button>}
      {typing.typers.length > 0 && <div className="typing-row fade-in" aria-live="polite"><span className="typing-dots" aria-hidden><i /><i /><i /></span>
        {typingLabel(typing.typers.map((u) => c.members.find((m) => m.user_id === u)?.profiles?.display_name).filter((n): n is string => !!n))}</div>}
      {c.can('write')
        ? <Composer key={id} onTyping={(t) => t ? typing.ping() : typing.stop()} convId={id} members={c.members} me={me} canMentionAll={c.can('mention_all')}
            reply={reply} replyName={reply ? whoName(reply.a) : ''} onCancelReply={() => setReply(null)} />
        : <div className="composer-locked">Seuls les admins peuvent écrire dans ce groupe.</div>}
    </div>}>
      <div className="messages">
        {active && <div className="filter-chips-bar fade-in">
          {filter.kinds.map((k) => <span key={k} className={`filter-chip${k === 'pinned' ? ' pinned-chip' : ''}`}>{kindLabel[k]}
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
            <Fold hidden={!keep(first)} dataKey={first.key} mid={first.m.id}>
              <div className="member-event"><span>{first.m.content}</span></div>
              {seenRow(first.m)}
            </Fold>
          </div>
          if (first.m?.kind === 'activity') return <div key={first.key} className={`msg-block${arrive}`}>
            {newDay && <div className="day-sep"><span>{day}</span></div>}
            <Fold hidden={!keep(first)} dataKey={first.key} mid={first.m.id}>
              {(() => {
                const card = isEventCreation(first.m) ? eventCard(first.m.tool_id!) : null
                return <Activity m={first.m} who={first.author === me ? 'Toi' : name} foot={card?.foot} title={card?.title} line={card?.line}
                  onOpen={() => first.m!.tool && first.m!.tool_id && nav(`/${TOOL_PATH[first.m!.tool]}/${first.m!.tool_id}`, { state: { from: `/c/${id}`, root: `/c/${id}` } })}>
                  {/* création d'un événement : qui vient / ne vient pas */}
                  {card?.body}
                </Activity>
              })()}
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
                  {segsOf(g, bare).map(({ kind, its, j }) => {
                    const it = its[0]
                    if (kind === 'grid') return <Fold key={it.key} line hidden={!its.some(keep)} dataKey={it.key} mid={it.m?.id} arrive={j > 0 && !mine && recent(it.created_at)}>
                      <PhotoGrid its={its} photoOf={(x) => (x.p ? x.p.photo : plainOf(x.m!)?.photo)!} mine={mine} last={j + its.length === g.length}
                        reactions={its.flatMap((x) => x.m ? reactsOf(x.m.id) : [])} me={me}
                        onReactions={(e) => { setReactsFor(its.flatMap((x) => x.m ? [x.m.id] : [])); setReactTab(e) }}
                        onPhoto={setViewPhoto} onMenu={(m) => { setSelected(m); setSelGroup(its.flatMap((x) => x.m ? [x.m] : [])) }} />
                    </Fold>
                    return <Fold key={it.key} line hidden={!keep(it)} dataKey={it.key} mid={it.m?.id} arrive={j > 0 && !mine && recent(it.created_at)}>
                    {it.m ? <Line m={it.m} plain={plainOf(it.m)} mine={mine} names={names} last={j === g.length - 1} onPhoto={setViewPhoto}
                        replyName={whoName} onJump={jumpStable} gone={(k) => goneKeys.has(k)} minute={minute}
                        onRead={(read, top) => setReading({ key: it.key, read, top })}
                        onMenu={() => setSelected(it.m!)} onTap={() => setQuick((q) => q?.id === it.m!.id ? null : it.m!)}
                        reactions={reactsOf(it.m.id)} me={me} onReactions={(e) => { setReactsFor([it.m!.id]); setReactTab(e) }} />
                      : <PendingLine p={it.p!} replyName={whoName} names={names} onRead={(read, top) => setReading({ key: it.key, read, top })} />}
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
              {seenRow([...g].reverse().find((it) => it.m)?.m)}
            </Fold>
          </div>
        })}
        <div ref={bottom} />
      </div>

      {/* Visionneuse : toutes les photos de la conv, de la plus ancienne à la plus récente (balayer pour passer de l'une à l'autre) */}
      <Lightbox photo={viewPhoto} photos={viewPhoto ? visible.filter((m) => !isHiddenSnap(m, me)).map((m) => plainOf(m)?.photo).filter((p): p is PhotoRef => !!p) : undefined}
        onClose={() => setViewPhoto(null)} dateOf={(p) => visible.find((m) => plainOf(m)?.photo?.path === p.path)?.created_at} />
      {(() => {
        const it = reading && items.find((x) => x.key === reading.key)
        const p = it && (it.m ? plainOf(it.m) : { text: it.p!.content, part: it.p!.part })
        if (!it || !p?.text || it.m?.deleted_at) return null
        const m = it.m
        const full = fullText(p)
        return <LongReader key={it.key} text={full.text} missing={full.missing} names={names} read={reading.read} top={reading.top} at={it.created_at}
          author={whoName(it.author)} avatarName={names.get(it.author ?? '') ?? '?'} avatar={c.members.find((x) => x.user_id === it.author)?.profiles?.avatar_url}
          onReply={m && c.mine && c.can('write') && !active ? () => { setReply({ c: it.key, a: it.author, x: p.text.slice(0, 140) }); setReading(null) } : undefined}
          onReact={m ? () => { setReading(null); setEmojiFor(m) } : undefined} onClose={() => setReading(null)} />
      })()}
      <SnapViewer snaps={snaps} onClose={() => setSnaps(null)} />
      <Sheet top open={filterOpen} onClose={() => setFilterOpen(false)} title="Filtrer les messages">
        <div className="filter-sheet">
          <div className="filter-chips">
            {([[null, 'Tous', null, visible.length],
              ['pinned', 'Épinglés', <IconPin size={15} />, visible.filter((m) => isPinned(m)).length],
              ['polls', 'Sondages', <IconPoll size={15} />, visible.filter((m) => m.poll_id).length],
              ['photos', 'Photos', <IconImage size={15} />, visible.filter(isPhotoMsg).length],
              ['voices', 'Vocaux', <IconMic size={15} />, visible.filter(isVoice).length],
              ['files', 'Fichiers', <IconClip size={15} />, visible.filter(isFile).length]] as [Kind | null, string, React.ReactNode, number][])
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

      <HoursSheet open={!!hoursFor} onClose={() => setHoursFor(null)} flex={!!hoursFor && chatEvents.flexOf(hoursFor)}
        mine={chatEvents.replies.find((r) => r.event_id === hoursFor && r.user_id === me)}
        suggest={chatEvents.replies.filter((r) => r.event_id === hoursFor).map((r) => r.from_time?.slice(0, 5)).filter((t): t is string => !!t).sort()[0] ?? null}
        onSave={async (going, from, to) => { const e = hoursFor!; setHoursFor(null); const { error } = await saveReply(e, me, going, from, to); if (error) notify(errMsg(error)); else chatEvents.reload() }} />
      <Sheet open={!!seenSheet} onClose={() => setSeenSheet(null)} title="Vu par">
        {seenSheet && <div className="sgroup-card who-list">
          {seenSheet.map((r) => <div key={r.user_id} className="srow">
            <Avatar name={r.profiles!.display_name} url={r.profiles!.avatar_url} size={32} />
            <span className="srow-text">{r.profiles!.display_name}</span>
          </div>)}
        </div>}
      </Sheet>
      {(() => {
        const rs = (reactsFor ?? []).flatMap(reactsOf)
        const emojis = [...new Set(rs.map((r) => r.emoji))]
        const list = rs.filter((r) => !reactTab || r.emoji === reactTab)
          .sort((a, b) => (a.user_id === me ? -1 : b.user_id === me ? 1 : whoName(a.user_id).localeCompare(whoName(b.user_id))))
        return <Sheet open={reactsFor != null && rs.length > 0} onClose={() => setReactsFor(null)} title="Réactions">
          {emojis.length > 1 && <div className="react-tabs">
            <button className={!reactTab ? 'on' : ''} onClick={() => setReactTab(null)}>Tous <small>{rs.length}</small></button>
            {emojis.map((e) => <button key={e} className={reactTab === e ? 'on' : ''} onClick={() => setReactTab(e)}>{e} <small>{rs.filter((r) => r.emoji === e).length}</small></button>)}
          </div>}
          <div className="sgroup-card who-list">
            {list.map((r) => {
              const p = c.members.find((m) => m.user_id === r.user_id)?.profiles
              const mineR = r.user_id === me
              const msg = messages.find((m) => m.id === r.message_id)
              return <button key={`${r.message_id}-${r.user_id}`} className="srow" disabled={!mineR}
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
            const x = pl?.text ? (m.poll_id ? withPollEmoji(pl.text, pollEmojiOf(m.poll_id)) : pl.text).slice(0, 140) : pl?.photo ? (pl.photo.v ? '🎬 Vidéo' : '📷 Photo') : pl?.file ? fileLabel(pl.file) : m.poll_id ? `${pollEmojiOf(m.poll_id)} Sondage` : '…'
            setReply({ c: m.client_id ?? `m${m.id}`, a: m.author_id, x }); setSelected(null)
          } : undefined}
          listen={pl?.text ? fullText(pl).text : undefined}
          onCopy={pl?.text ? () => { navigator.clipboard?.writeText(fullText(pl).text); setSelected(null) } : undefined}
          pin={m && c.can('pin') ? { pinned: isPinned(m), until: m.pinned_until, onPin: pin, onUnpin: () => act(() => supabase.rpc('unpin_message', { msg: m.id })) } : undefined}
          onDelete={m && (mineSel || c.can('delete_others')) ? async () => {
            setSelected(null)  // le menu se ferme : la confirmation reste bien visible
            const what = pl?.photo ? (pl.photo.v ? 'cette vidéo' : 'cette photo') : pl?.file ? (pl.file.a ? 'ce vocal' : 'ce fichier') : 'ce message'
            if (await ask(`Supprimer ${what} pour tout le monde ?`)) {
              // message en morceaux : tous supprimés, les suivants d'abord (et ceux pas encore partis annulés)
              const g = pl?.part?.i === 1 ? pl.part.g : null
              if (g) pendingParts(g).forEach((p) => cancelPending(p.client_id))
              const ids = g ? [...(parts.get(g)?.values() ?? [])].flatMap((x) => x.m && x.m.id !== m.id ? [x.m.id] : []) : []
              act(async () => {
                for (const id of [...ids, m.id]) { const r = await supabase.rpc('delete_message', { msg: id }); if (r.error) return r }
                return { error: null }
              })
            }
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
            if (pl.file) { const f = pl.file; return { label: f.a ? 'Télécharger le vocal' : 'Télécharger le fichier', run: () => { close(); saveChatFile(f).catch(fail) } } }
          })()} />
      })()}
    </Screen>
  )
}
