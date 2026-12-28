import { HeaderMenu } from '../components/HeaderMenu'
import { BackButton } from '../components/BackButton'
import { LimitedInput } from '../components/LimitedInput'
import { notify } from '../components/Dialog'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase, errMsg, type Tag } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { norm } from '../lib/format'
import { loadFriends, cachedFriends, friendLink, loadCircleTags, cachedCircleTags, matchesTag, NO_TAG, TAG_COLORS, type FriendWithTags } from '../lib/friends'
import { Screen } from '../components/Layout'
import { Avatar } from '../components/Avatar'
import { CircleChip, TagChip } from '../components/TagChip'
import { IconShare, IconTag, IconSearch, IconUserPlus, IconClose, IconScan, IconPlus } from '../components/Icons'
import { Sheet } from '../components/Sheet'
import { QrSheet, QrScanner } from '../components/Qr'
import { useCircles, CircleSheets, CircleRow, type Circle } from '../components/Circles'
import { SGroup, SRow } from '../components/SettingsRow'
import { ProfileEditor } from '../components/ProfileEditor'
import { EmptyState } from '../components/EmptyState'

type Suggestion = { id: string; display_name: string; avatar_url: string | null; common: number }

export default function Friends() {
  const { profile } = useAuth()
  const nav = useNavigate()
  const [friends, setFriends] = useState<FriendWithTags[]>(() => cachedFriends().friends)
  const [tags, setTags] = useState<Tag[]>(() => cachedFriends().tags)
  const [code, setCode] = useState('')
  const [adding, setAdding] = useState(false)
  const [search, setSearch] = useState('')
  const [msg, setMsg] = useState('')
  const [editing, setEditing] = useState<FriendWithTags | null>(null)
  const [newTag, setNewTag] = useState('')
  const [filter, setFilter] = useState<string | null>(null)
  const [editProfile, setEditProfile] = useState(false)
  const [qr, setQr] = useState(false)
  const [scan, setScan] = useState(false)
  const { circles, load: loadCircles } = useCircles()
  const [circleTags, setCircleTags] = useState(cachedCircleTags)
  const [circle, setCircle] = useState<Circle | null>(null)
  const [creating, setCreating] = useState(false)
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])

  const load = useCallback(async () => {
    let r
    try { r = await loadFriends() } catch (e) { if (navigator.onLine) setMsg(`Erreur : ${errMsg(e)}`); return }
    setFriends(r.friends); setTags(r.tags)
    setEditing((e) => (e ? r.friends.find((f) => f.id === e.id) ?? null : null))
  }, [])
  useEffect(() => { load() }, [load])

  // Tags automatiques : relus dès qu'un cercle change (hors ligne : dernière version connue)
  const me = profile?.id
  useEffect(() => {
    if (!circles || !me) return
    let stale = false
    loadCircleTags(circles, me).then((r) => { if (!stale) setCircleTags(r) }).catch(() => { /* cache */ })
    return () => { stale = true }
  }, [circles, me])

  // Suggestions (au moins 3 amis en commun), chargées à l'ouverture de « Nouvel ami »
  useEffect(() => {
    if (!adding) return
    supabase.rpc('friend_suggestions').then(({ data, error }) => { if (!error) setSuggestions((data ?? []) as Suggestion[]) })
  }, [adding])
  const addSuggested = async (s: Suggestion) => {
    const { error } = await supabase.rpc('add_suggested_friend', { who: s.id })
    if (error) return notify(errMsg(error))
    setSuggestions((xs) => xs.filter((x) => x.id !== s.id))
    setMsg(`${s.display_name} ajouté(e) !`)
    load()
  }

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    setMsg('')
    const { data, error } = await supabase.rpc('add_friend_by_code', { code })
    if (error) return setMsg(errMsg(error))
    const friend = data as { id: string | null; display_name: string } | null
    if (!friend?.id) return setMsg('Code inconnu')
    setMsg(`${friend.display_name} ajouté(e) !`)
    setCode(''); setAdding(false); load()
  }

  // Avatar : paramètres de la conv avec l'ami ; le reste de la ligne : la conv
  const openDm = async (friendId: string, settings = false) => {
    const { data, error } = await supabase.rpc('get_or_create_dm', { friend: friendId })
    if (error) return notify(errMsg(error))
    nav(`/c/${data}${settings ? '/settings' : ''}`, { state: { from: '/friends' } })
  }

  const toggleTag = async (tag: Tag, on: boolean) => {
    if (!editing) return
    const q = on
      ? supabase.from('friend_tags').insert({ tag_id: tag.id, friend_id: editing.id })
      : supabase.from('friend_tags').delete().eq('tag_id', tag.id).eq('friend_id', editing.id)
    const { error } = await q
    if (error) notify(errMsg(error))
    load()
  }

  const createTagFor = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing || !newTag.trim()) return
    const { data, error } = await supabase.from('tags')
      .insert({ name: newTag.trim(), color: TAG_COLORS[tags.length % TAG_COLORS.length] }).select().single()
    if (error) return notify(errMsg(error))
    await supabase.from('friend_tags').insert({ tag_id: data.id, friend_id: editing.id })
    setNewTag(''); load()
  }

  const circlesOf = (id: string) => circleTags.filter((c) => c.memberIds.includes(id))
  const shownCircles = circleTags.filter((c) => friends.some((f) => c.memberIds.includes(f.id)))
  // tag ou cercle supprimé pendant qu'il filtrait : on revient à tous les amis
  const active = filter === NO_TAG || [...tags, ...shownCircles].some((t) => t.id === filter) ? filter : null
  const pick = (id: string) => setFilter(active === id ? null : id)
  const dim = (id: string) => (active && active !== id ? 'dim' : '')
  const hasNoTag = active === NO_TAG || friends.some((f) => matchesTag(f, circleTags, NO_TAG))
  const shown = friends
    .filter((f) => matchesTag(f, circleTags, active))
    .filter((f) => norm(f.display_name).includes(norm(search.trim())))

  return (
    <Screen header={<>
      <BackButton to="/" />
      <h1>Amis</h1>
      <HeaderMenu />
      <Link to="/tags" className="icon-btn" aria-label="Gérer les tags"><IconTag /></Link>
    </>}>
      {profile && (
        <div className="card me-card">
          <button className="me-avatar" onClick={() => setEditProfile(true)} aria-label="Modifier mon profil">
            <Avatar name={profile.display_name} url={profile.avatar_url} size={52} />
          </button>
          <button className="me-info" onClick={() => setEditProfile(true)} aria-label={`Modifier mon profil (${profile.display_name})`}>
            <span className="me-name">{profile.display_name}</span>
            <span className="me-code">Mon code : <b>{profile.friend_code}</b></span>
          </button>
          <button className="icon-btn" onClick={() => setQr(true)} aria-label="Inviter"><IconShare /></button>
        </div>
      )}

      {/* Une seule barre : recherche d'amis, ou saisie du code quand on ajoute un ami */}
      <form className={`search-bar${adding ? ' adding' : ''}`} onSubmit={add}>
        <div className="search-field">
          {adding ? <IconUserPlus /> : <IconSearch />}
          {adding
            ? <input key="code" inputMode="numeric" pattern="[0-9]{5}" maxLength={5} placeholder="Code ami (5 chiffres)" autoFocus
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
            : <input key="search" type="search" placeholder="Rechercher un ami…" value={search} onChange={(e) => setSearch(e.target.value)} />}
          {adding && <button type="button" className="icon-btn small-btn" onClick={() => setScan(true)} aria-label="Scanner un QR code"><IconScan /></button>}
          {adding && <button type="button" className="icon-btn small-btn" onClick={() => { setAdding(false); setCode(''); setMsg('') }} aria-label="Annuler"><IconClose /></button>}
        </div>
        {adding
          ? <button className="btn primary" disabled={code.length !== 5}>Ajouter</button>
          : <button type="button" className="btn" onClick={() => { setAdding(true); setMsg('') }}>Nouvel ami</button>}
      </form>
      {msg && <p className="info center">{msg}</p>}
      {adding && suggestions.length > 0 && (
        <div className="suggestions">
          <div className="section-title">Suggestions</div>
          {suggestions.map((s) => (
            <div key={s.id} className="friend-row">
              <div className="friend-main">
                <Avatar name={s.display_name} url={s.avatar_url} />
                <div>
                  <div className="friend-name">{s.display_name}</div>
                  <div className="muted small">{s.common} amis en commun</div>
                </div>
              </div>
              <button className="btn small" onClick={() => addSuggested(s)} aria-label={`Ajouter ${s.display_name}`}><IconUserPlus /> Ajouter</button>
            </div>
          ))}
        </div>
      )}
      {profile && <QrSheet open={qr} onClose={() => setQr(false)} url={friendLink(profile.friend_code)} title="Mon invitation"
        text={`Ajoute-moi sur LePtiGrp ! Code : ${profile.friend_code}`}
        caption={`Fais-le scanner pour t'ajouter en ami. Code : ${profile.friend_code}`}>
        <SGroup title="Ou partager un cercle d'amis" note="Qui ouvre le lien d'un cercle devient ami avec tout le cercle. Chaque membre peut le modifier, pour tout le monde.">
          {(circles ?? []).map((c) => <CircleRow key={c.id} c={c} onClick={() => { setQr(false); setCircle(c) }} />)}
          <SRow icon={<IconPlus size={18} />} label="Créer un cercle" chevron={false} onClick={() => { setQr(false); setCreating(true) }} />
        </SGroup>
      </QrSheet>}
      <CircleSheets open={circle} setOpen={setCircle} creating={creating} setCreating={setCreating} reload={loadCircles} />
      <QrScanner open={scan} onClose={() => setScan(false)} />

      {(tags.length > 0 || shownCircles.length > 0) && (
        <div className="chip-filter truncate">
          {tags.map((t) => (
            <span key={t.id} className={dim(t.id)}><TagChip tag={t} onClick={() => pick(t.id)} /></span>
          ))}
          {shownCircles.map((c) => (
            <span key={c.id} className={dim(c.id)}><CircleChip name={c.name} pressed={active === c.id} onClick={() => pick(c.id)} /></span>
          ))}
          {hasNoTag && <span className={dim(NO_TAG)}>
            <button type="button" className="chip no-tag" aria-pressed={active === NO_TAG} onClick={() => pick(NO_TAG)}>Sans tag</button>
          </span>}
        </div>
      )}

      <div className="list">
        {shown.map((f) => (
          <div key={f.id} className="friend-row">
            <button className="friend-avatar" onClick={() => openDm(f.id, true)} aria-label={`Paramètres de la conversation avec ${f.display_name}`}>
              <Avatar name={f.display_name} url={f.avatar_url} />
            </button>
            <button className="friend-main" onClick={() => openDm(f.id)}>
              <div>
                <div className="friend-name">{f.display_name}</div>
                <div className="chips">
                  {f.tags.map((t) => <TagChip key={t.id} tag={t} />)}
                  {circlesOf(f.id).map((c) => <CircleChip key={c.id} name={c.name} />)}
                </div>
              </div>
            </button>
            <button className="icon-btn" onClick={() => setEditing(f)} aria-label="Modifier"><IconTag size={20} /></button>
          </div>
        ))}
        {friends.length > 0 && shown.length === 0 && <p className="empty">Aucun ami trouvé.</p>}
        {friends.length === 0 && <EmptyState icon={<IconUserPlus size={34} />} title="Pas encore d'amis" text="Partage ton code ou ton lien pour ajouter tes premiers amis." />}
      </div>

      <ProfileEditor open={editProfile} onClose={() => setEditProfile(false)} />

      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing ? `Tags de ${editing.display_name}` : ''}>
        {editing && <>
          <div className="tag-checks">
            {tags.map((t) => {
              const on = editing.tags.some((x) => x.id === t.id)
              return (
                <label key={t.id} className="check-row">
                  <input type="checkbox" checked={on} onChange={(e) => toggleTag(t, e.target.checked)} />
                  <TagChip tag={t} />
                </label>
              )
            })}
          </div>
          <form className="inline-form" onSubmit={createTagFor}>
            <LimitedInput placeholder="Nouveau tag" value={newTag} max={30} onChange={(e) => setNewTag(e.target.value)} />
            <button className="btn" disabled={!newTag.trim()}>Créer</button>
          </form>
        </>}
      </Sheet>
    </Screen>
  )
}
