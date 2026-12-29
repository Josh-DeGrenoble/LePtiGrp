import { useTypingIn, typerName, typingLabel } from '../lib/typing'
import { useConvSizes, isCrowd } from '../lib/convSizes'
import { HeaderMenu } from '../components/HeaderMenu'
import { ask, notify } from '../components/Dialog'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase, errMsg, type ConvSummary, liveChannel, onResubscribe } from '../lib/supabase'
import { useMe } from '../lib/auth'
import { norm, shortDate, deletedLabel, toolLine, fileLabel } from '../lib/format'
import { Screen } from '../components/Layout'
import { Avatar } from '../components/Avatar'
import { IconGear, IconPlus, IconUser, IconStar, IconSearch, IconCalendarPlus, IconChat, IconUserPlus, IconImage, IconPlay, IconClock } from '../components/Icons'
import { useUnseen, markSnapsSeen } from '../lib/snaps'
import { SnapViewer, type Snap } from '../components/SnapViewer'
import { EmptyState } from '../components/EmptyState'
import { hiddenPending, readCache, useAllPending, useOnline, type Pending } from '../lib/network'
import { Sheet, SheetButton } from '../components/Sheet'
import { NotifToggles, ActivityToggles } from '../components/NotifToggles'
import { useOnResume } from '../lib/network'
import { cachedConversations, fetchConversations } from '../lib/myConversations'
import { useLongPress } from '../components/useLongPress'
import { useDecrypted, type CipherRow } from '../lib/e2ee'
import { WeekStrip } from '../components/WeekStrip'
import { useHomeCalendar } from '../lib/homeStrip'
import { HomeCamera } from '../components/HomeCamera'
import { AppLogo } from '../components/AppLogo'
import { AdminBadge } from '../components/AnnouncementCard'
import type { Announcement } from '../lib/announcements'
import { useAnnouncements } from '../lib/useAnnouncements'

export default function Conversations() {
  const showCal = useHomeCalendar()
  const me = useMe()
  const [convs, setConvs] = useState<ConvSummary[]>(cachedConversations)
  const sizes = useConvSizes(convs)
  const [loaded, setLoaded] = useState(false)
  // boutons du widget Android : /?rappel=AAAA-MM-JJ ouvre la création sur « Rappel perso », /?photo=1 l'appareil photo ;
  // l'adresse redevient l'accueil, qui reste dessous pour le retour
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const [camera, setCamera] = useState(false)
  useEffect(() => {
    const day = params.get('rappel')
    if (day === null && !params.has('photo')) return
    setParams({}, { replace: true })
    if (day !== null) nav(`/calendar/new?${new URLSearchParams({ type: 'rappel', day })}`, { state: { from: '/', root: '/' } })
    else setCamera(true)
  }, [params, setParams, nav])
  const [selected, setSelected] = useState<ConvSummary | null>(null)

  // Photos / vidéos pas encore ouvertes : bouton sur la ligne de la conv (façon Snap)
  const unseen = useUnseen()
  const reloadUnseen = unseen.reload
  const load = useCallback(async () => {
    reloadUnseen()  // en parallèle de la liste (pas l'un après l'autre)
    const data = await fetchConversations()
    if (data) setConvs(data)
    setLoaded(true)
  }, [reloadUnseen])
  const plainSnap = useDecrypted(unseen.rows)
  const [snaps, setSnaps] = useState<Snap[] | null>(null)
  const snapsOf = (c: ConvSummary): Snap[] => unseen.rows.filter((m) => m.conversation_id === c.id).flatMap((m) => {
    const p = plainSnap(m)
    return p?.photo ? [{ id: m.id, photo: p.photo, at: m.created_at, text: p.text || undefined,
      who: c.is_group ? unseen.names[m.author_id ?? ''] ?? c.name ?? '' : c.name ?? '' }] : []
  })
  // illisibles (clé manquante, message altéré) : rien à montrer, on ne garde pas le bouton pour elles
  useEffect(() => {
    const bad = unseen.rows.filter((m) => { const p = plainSnap(m); return !!p && (p.status === 'locked' || p.status === 'invalid' || !p.photo) })
    if (bad.length) markSnapsSeen(bad.map((m) => m.id))
  })

  useOnResume(load)

  useEffect(() => {
    load()
    // une rafale d'événements (plusieurs messages, lecture…) = un seul rechargement
    let t = 0
    const soon = () => { clearTimeout(t); t = window.setTimeout(load, 400) }
    const ch = liveChannel('convs-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: `user_id=eq.${me}` }, soon)
      .subscribe(onResubscribe(soon))
    return () => { clearTimeout(t); supabase.removeChannel(ch) }
  }, [load, me])

  // Dernier message : renvoyé chiffré par le serveur, déchiffré ici
  const lastRows = useMemo(() => new Map<string, CipherRow>(convs.map((c) => [c.id, {
    conversation_id: c.id, author_id: c.last_author_id ?? null, content: c.last_content,
    ciphertext: c.last_ciphertext, epoch: c.last_epoch, client_id: c.last_client_id,
  }])), [convs])
  const rowList = useMemo(() => [...lastRows.values()], [lastRows])
  const plainOf = useDecrypted(rowList)
  const lastText = (c: ConvSummary) => {
    const r = lastRows.get(c.id)
    if (!r) return null
    // supprimé : vidé par le serveur (sans deleted-preview.sql, un message vidé est aussi reconnu à son contenu vide)
    if (c.last_deleted || (c.last_kind === 'msg' && c.last_client_id && !r.content && !r.ciphertext)) return `🚫 ${deletedLabel(c.last_media_kind)}`
    if (!r.content && !r.ciphertext) return null
    if (c.last_kind === 'activity') return toolLine(c.last_content)
    const p = plainOf(r)
    return !p ? '🔒' : p.status === 'locked' ? '🔒 Message chiffré' : p.status === 'invalid' ? '⚠️ Message illisible' : ((p.part?.x ? `${p.part.x}…` : p.text) || (p.photo ? (p.photo.v ? '🎬 Vidéo' : '📷 Photo') : p.file ? fileLabel(p.file) : ''))
  }
  // Messages pas encore partis (hors ligne, ou envoi qui traîne plus de 2 s) : signalés sur la ligne de la conv
  const outbox = useAllPending()
  const online = useOnline()
  const [, tick] = useState(0)
  const fresh = outbox.filter((p) => !p.failed && Date.now() - Date.parse(p.created_at) < 2000)
  useEffect(() => {
    if (!fresh.length) return
    const t = setTimeout(() => tick((n) => n + 1), 2100)
    return () => clearTimeout(t)
  }, [fresh.length])
  const pendingOf = (c: ConvSummary) => outbox.filter((p) => p.conversation_id === c.id && !hiddenPending(p, outbox) && (p.failed || !online || !fresh.includes(p)))
  const [q, setQ] = useState('')
  const shown = convs.filter((c) => !q.trim() || norm(c.name ?? '').includes(norm(q.trim())))
  const favs = shown.filter((c) => c.is_favorite)
  const others = shown.filter((c) => !c.is_favorite)
  const typingIn = useTypingIn(convs.map((c) => c.id), me)
  const typingOf = (c: ConvSummary) => {
    const us = typingIn[c.id]
    if (!us?.length) return ''
    if (!c.is_group) return 'écrit…'
    return typingLabel(us.map((u) => typerName(c.id, u) || 'Quelqu\'un'))
  }
  const row = (c: ConvSummary) => {
    const s = snapsOf(c)
    return <ConvRow key={c.id} c={c} last={lastText(c)} me={me} onMenu={() => setSelected(c)} crowd={isCrowd(sizes, c)}
      pending={pendingOf(c)} typing={typingOf(c)} snaps={s.length} snapVideo={s.length > 0 && s.every((x) => x.photo.v)} onSnaps={() => setSnaps(s)} />
  }

  // Conv officielle : à sa place parmi les autres, selon la date de la dernière annonce
  const { list: annonces } = useAnnouncements()
  const lastAnnonce = annonces[annonces.length - 1]
  const official = lastAnnonce && (!q.trim() || norm('LePtiGrp annonces').includes(norm(q.trim())))
    ? <OfficialRow key="annonces" last={lastAnnonce} unread={annonces.filter((a) => !a.read_at).length} /> : null
  const officialAt = official ? others.filter((c) => Date.parse(c.last_message_at) > Date.parse(lastAnnonce.created_at)).length : 0

  const updateMember = async (patch: Partial<ConvSummary> & { hidden_at?: string }) => {
    if (!selected) return
    const { error } = await supabase.from('members').update(patch).eq('conversation_id', selected.id).eq('user_id', me)
    if (error) return notify(errMsg(error))
    setSelected({ ...selected, ...patch })
    load()
  }

  const leave = async () => {
    if (!selected || !(await ask(`Quitter « ${selected.name} » ?`))) return
    const { error } = await supabase.rpc('leave_conversation', { conv: selected.id })
    if (error) return notify(errMsg(error))
    setSelected(null); load()
  }

  return (
    <Screen header={<>
      <Link to="/friends" className="icon-btn" aria-label="Amis"><IconUser /></Link>
      <h1 className="brand">LePtiGrp</h1>
      <HeaderMenu />
      <Link to="/settings" className="icon-btn" aria-label="Paramètres"><IconGear /></Link>
    </>}>
      {!loaded && convs.length === 0 && <div className="conv-list skeleton-list" aria-label="Chargement…">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="sk-conv" style={{ animationDelay: `${i * 90}ms` }}>
          <span className="sk sk-avatar" /><span className="sk-lines"><span className="sk" style={{ width: `${45 + (i * 13) % 30}%` }} /><span className="sk" style={{ width: `${60 + (i * 17) % 30}%` }} /></span>
        </div>)}
      </div>}
      {loaded && convs.length === 0 && <EmptyState icon={<IconChat size={36} />} title="Aucune discussion pour l'instant"
        text="Ajoute des amis puis touche l'un d'eux pour discuter, ou crée un groupe."
        action={<><Link to="/friends" className="btn primary with-icon"><IconUserPlus size={18} /> Ajouter des amis</Link>
          <Link to="/new" className="btn">Créer un groupe</Link></>} />}
      {showCal && convs.length > 0 && <WeekStrip />}
      {convs.length > 4 && <label className="conv-search"><IconSearch />
        <input placeholder="Rechercher" value={q} onChange={(e) => setQ(e.target.value)} type="search" /></label>}
      {favs.length > 0 && <section className="conv-section">
        <div className="conv-list">{favs.map(row)}</div>
      </section>}
      {(others.length > 0 || official) && <section className="conv-section">
        <div className="conv-list">{others.slice(0, officialAt).map(row)}{official}{others.slice(officialAt).map(row)}</div>
      </section>}
      {q && shown.length === 0 && !official && <p className="empty">Aucune discussion trouvée.</p>}
      <Link to="/new" className="fab home-plus" aria-label="Nouveau groupe"><IconPlus size={32} /></Link>
      <Link to="/calendar/new" state={{ from: '/', root: '/' }} className="fab event-fab" aria-label="Nouvel événement ou rappel"><IconCalendarPlus size={28} /></Link>
      <HomeCamera convs={convs} me={me} ask={camera} onAsked={() => setCamera(false)} />
      <SnapViewer snaps={snaps} onClose={() => setSnaps(null)} />

      <Sheet open={!!selected} onClose={() => setSelected(null)} title={selected?.name ?? ''}>
        {selected && <>
          <button className="toggle-row fav-row" onClick={() => updateMember({ is_favorite: !selected.is_favorite })} aria-pressed={selected.is_favorite}>
            <span>Favori</span>
            <span className="fav-star"><IconStar size={24} filled={selected.is_favorite} /></span>
          </button>
          <div className="sheet-section">Notifications</div>
          <NotifToggles prefs={selected} onChange={updateMember} />
          <div className="sheet-section">Notifs des outils</div>
          <ActivityToggles prefs={selected} onChange={updateMember} />
          <div className="sheet-sep" />
          <SheetButton danger onClick={async () => {
            if (!(await ask(selected.is_group ? 'Supprimer la conversation ? Elle disparaît de ta liste (tu restes dans le groupe) et revient au prochain message, sans l\'historique.'
              : 'Supprimer la conversation ? Elle disparaît de ta liste. Si l\'autre la supprime aussi, elle est effacée pour de bon, photos comprises.'))) return
            await updateMember({ hidden_at: new Date().toISOString() }); setSelected(null)
          }}>
            Supprimer la conversation
          </SheetButton>
          {selected.is_group && <SheetButton danger onClick={leave}>Quitter le groupe</SheetButton>}
        </>}
      </Sheet>
    </Screen>
  )
}

function ConvRow({ c, last, me, onMenu, crowd, snaps, snapVideo, onSnaps, pending, typing }: {
  c: ConvSummary; last: string | null; me: string; onMenu: () => void; crowd: boolean; snaps: number; snapVideo: boolean; onSnaps: () => void; typing: string
  pending: Pending[]
}) {
  const nav = useNavigate()
  const press = useLongPress(onMenu, () => nav(`/c/${c.id}`))
  const name = c.name ?? 'Discussion'
  const unread = c.unread > 0
  // « Toi : » pour mes messages ; le prénom de l'auteur seulement dans les groupes
  const who = c.last_kind === 'member' ? null : c.last_author_id === me ? 'Toi' : c.is_group ? c.last_author?.split(' ')[0] : null
  const draft = readCache<string>(`draft:${c.id}`, '')
  // le plus important d'abord : un échec, sinon le dernier message en attente
  const out = pending.find((p) => p.failed) ?? pending[pending.length - 1]
  return (
    <div className={`conv-row${unread ? ' unread' : ''}`} {...press} role="button" tabIndex={0}>
      <button className="avatar-btn" aria-label="Paramètres" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}
        onClick={() => nav(`/c/${c.id}/settings`)}>
        <Avatar name={name} url={c.avatar_url} group={crowd} size={52} />
      </button>
      <div className="conv-main">
        <div className="conv-top">
          <span className="conv-name">{name}</span>
          {out ? <span className={`conv-date conv-out${out.failed ? ' failed' : ''}`}>{out.failed ? '⚠️' : <IconClock size={15} />}</span>
            : <span className="conv-date">{shortDate(c.last_message_at)}</span>}
        </div>
        <div className="conv-bottom">
          <span className="conv-last">{typing ? <b className="conv-typing">{typing}</b> : out ? <><b className={`conv-pending${out.failed ? ' failed' : ''}`}>{out.failed ? 'Non envoyé' : pending.length > 1 ? `${pending.length} en attente` : 'En attente'} : </b>{outText(out)}</>
            : draft ? <><b className="conv-draft">Brouillon : </b>{draft}</> : last ? <>{who && <b>{who} : </b>}{last}</> : <i>Aucun message</i>}</span>
          {unread && !snaps && <span className="badge">{c.unread > 99 ? '99+' : c.unread}</span>}
        </div>
      </div>
      {snaps > 0 && <button className="snap-btn pop-in" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}
        onClick={onSnaps} aria-label={`Voir ${snaps} ${snapVideo ? 'vidéo' : 'photo'}${snaps > 1 ? 's' : ''}`}>
        {snapVideo ? <IconPlay size={20} /> : <IconImage size={20} />}{snaps > 1 && <small>{snaps}</small>}
      </button>}
    </div>
  )
}

/** Ligne de la conv officielle « LePtiGrp » (annonces des admins) */
function OfficialRow({ last, unread }: { last: Announcement; unread: number }) {
  return (
    <Link to="/annonces" className={`conv-row official${unread ? ' unread' : ''}`}>
      <AppLogo size={52} className="official-logo" />
      <div className="conv-main">
        <div className="conv-top"><span className="conv-name">LePtiGrp <AdminBadge /></span><span className="conv-date">{shortDate(last.created_at)}</span></div>
        <div className="conv-bottom"><span className="conv-last">📣 {last.title}</span>{unread > 0 && <span className="badge">{unread}</span>}</div>
      </div>
    </Link>
  )
}

const outText = (p: Pending) => p.content || (p.photo ? (p.photo.v ? '🎬 Vidéo' : '📷 Photo') : p.file ? fileLabel(p.file) : '')
