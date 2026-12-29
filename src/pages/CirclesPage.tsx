import { HeaderMenu } from '../components/HeaderMenu'
import { BackButton } from '../components/BackButton'
import { LimitedInput } from '../components/LimitedInput'
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { norm } from '../lib/format'
import { loadFriends, cachedFriends, withCircles, TAG_COLORS, type Circle, type FriendWithTags } from '../lib/friends'
import { textOn } from '../lib/accent'
import { Screen } from '../components/Layout'
import { Avatar } from '../components/Avatar'
import { CircleSheets } from '../components/Circles'
import { EmptyState } from '../components/EmptyState'
import { IconPencil, IconPlus, IconShare, IconUsers } from '../components/Icons'
import { ask, notify } from '../components/Dialog'

/**
 * Page Cercles : barre des cercles dont je suis membre, puis réglages du cercle choisi (nom, couleur, invitation)
 * et mes amis avec recherche. Toucher un ami l'ajoute au cercle ou l'en retire. Tout vaut pour tous les membres.
 */
export default function CirclesPage() {
  const me = useAuth().profile?.id
  const [{ friends, tags, circles }, setData] = useState(cachedFriends)
  const [picked, setPicked] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [inviting, setInviting] = useState<Circle | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try { setData(await loadFriends()) } catch (e) { notify(errMsg(e)) }
  }, [])
  useEffect(() => { load() }, [load])

  // même ordre (et mêmes cercles) que les pastilles des amis
  const mine = tags.map((t) => circles.find((c) => c.id === t.id)!)
  const circle = mine.find((c) => c.id === picked) ?? mine[0] ?? null

  // Sens de l'animation : le nouveau cercle arrive du côté où il se trouve dans la barre
  const prevIdx = useRef(0)
  const idx = circle ? mine.indexOf(circle) : 0
  const dir = idx >= prevIdx.current ? 'right' : 'left'
  useEffect(() => { prevIdx.current = idx }, [idx])
  const select = (id: string, el: HTMLElement) => {
    setPicked(id); setRenaming(false)
    el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }

  /** Affiché tout de suite, puis relu : en cas d'erreur, on revient à ce que dit le serveur */
  const change = async (patch: Partial<Circle>, fn: string, args: Record<string, unknown>) => {
    const id = circle.id
    setData((d) => withCircles(d.friends, d.circles.map((c) => (c.id === id ? { ...c, ...patch } : c))))
    const { data, error } = await supabase.rpc(fn, { circle: id, ...args })
    if (error) notify(errMsg(error))
    await load()
    return error ? null : data
  }

  const toggle = async (f: FriendWithTags) => {
    const on = !has(f)
    setBusy(f.id)
    const n = await change({
      member_ids: on ? [...circle.member_ids, f.id] : circle.member_ids.filter((x) => x !== f.id),
      members: circle.members + (on ? 1 : -1),
    }, on ? 'circle_add' : 'circle_remove', { who: f.id })
    setBusy(null)
    if (on && typeof n === 'number' && n > 0) notify(`${f.display_name} ajouté(e) : ${n} ${n > 1 ? 'nouvelles amitiés' : 'nouvelle amitié'} dans le cercle.`)
  }

  const leave = async () => {
    if (await ask(`Quitter le cercle « ${circle.name} » ? Tes amis restent tes amis.`)) change({ mine: false }, 'circle_remove', { who: me })
  }
  const remove = async () => {
    if (await ask(`Supprimer le cercle « ${circle.name} » pour tout le monde ? Les amitiés déjà créées restent.`)) change({ mine: false }, 'delete_circle', {})
  }

  const has = (f: FriendWithTags) => !!circle && circle.member_ids.includes(f.id)
  const shown = friends.filter((f) => norm(f.display_name).includes(norm(search.trim())))
  const inside = shown.filter(has)
  const others = shown.filter((f) => !has(f))
  // membres qui ne sont pas mes amis : comptés, pas affichés
  const hidden = circle ? Math.max(0, circle.members - circle.member_ids.length) : 0

  const row = (f: FriendWithTags, i: number) => {
    const on = has(f)
    return (
      <button key={f.id} className={`tag-friend${on ? ' on' : ''}`} onClick={() => toggle(f)} aria-pressed={on} disabled={busy !== null}
        data-i={Math.min(i, 12)}
        style={on ? { background: circle.color + '22' } : undefined}>
        <Avatar name={f.display_name} url={f.avatar_url} size={36} />
        <span>{f.display_name}</span>
        <span className="tag-dot" style={on ? { background: circle.color, borderColor: circle.color } : undefined} />
      </button>
    )
  }

  return (
    <Screen header={<>
      <BackButton to="/friends" />
      <h1>Cercles d'amis</h1>
      <HeaderMenu />
    </>}>
      {circle && <div className="tag-bar">
        {mine.map((c) => (
          <button key={c.id} className={`tag-tab${c === circle ? ' on' : ''}`} onClick={(e) => select(c.id, e.currentTarget)} aria-pressed={c === circle}
            style={c === circle ? { background: c.color, borderColor: c.color, color: textOn(c.color) } : { color: c.color, borderColor: c.color }}>
            <span className="tag-tab-name">{c.name}</span><small>{c.members}</small>
          </button>
        ))}
        <button className="tag-tab new" onClick={() => setCreating(true)} aria-label="Nouveau cercle"><IconPlus size={16} /></button>
      </div>}

      {!circle ? <EmptyState icon={<IconUsers size={34} />} title="Pas encore de cercle" text="Famille, ski, boulot… Dans un cercle, tout le monde devient ami, et sa couleur s'affiche sur tes amis."
        action={<button className="btn primary" onClick={() => setCreating(true)}>Créer un cercle</button>} /> : <>
        <div className={`tag-settings slide-${dir}`} key={`s-${circle.id}`} style={{ '--bar': circle.color } as React.CSSProperties}>
          {renaming ? (
            <LimitedInput className="title-input" defaultValue={circle.name} max={40} autoFocus onFocus={(e) => e.target.select()}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setRenaming(false) }}
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== circle.name) change({ name: v }, 'rename_circle', { circle_name: v }); setRenaming(false) }} />
          ) : (
            <button className="title-edit" onClick={() => setRenaming(true)} style={{ color: circle.color }}>
              <span>{circle.name}</span><IconPencil />
            </button>
          )}
          <button className="btn small" onClick={() => setInviting(circle)}><IconShare size={16} /> Inviter</button>
          <div className="colors small-colors">
            {TAG_COLORS.map((c) => (
              <button key={c} className={`color${c === circle.color ? ' on' : ''}`} style={{ background: c }} onClick={() => { if (c !== circle.color) change({ color: c }, 'set_circle_color', { circle_color: c }) }} aria-label={c} />
            ))}
          </div>
          <div className="circle-links">
            <button className="link small" onClick={leave}>Quitter</button>
            <button className="link danger small" onClick={remove}>Supprimer</button>
          </div>
        </div>
        <p className="muted small circle-hint">Nom, couleur et membres sont les mêmes pour tout le cercle. Un ami ajouté devient ami avec tous les membres.</p>

        <input className="search" type="search" placeholder="Rechercher un ami…" value={search} onChange={(e) => setSearch(e.target.value)} />

        <div key={`l-${circle.id}`} className="tag-lists">
          {inside.length > 0 && <div className="section-title">Dans le cercle avec toi ({inside.length})</div>}
          <div className="list">{inside.map(row)}</div>
          {hidden > 0 && <p className="muted small circle-hint">Et {hidden} {hidden > 1 ? 'personnes qui ne sont pas tes amis' : "personne qui n'est pas ton ami"}.</p>}
          {others.length > 0 && <div className="section-title">Autres amis</div>}
          <div className="list">{others.map(row)}</div>
        </div>
        {shown.length === 0 && <p className="empty">Aucun ami trouvé.</p>}
      </>}
      <CircleSheets linkOnly open={inviting} setOpen={setInviting} creating={creating} setCreating={setCreating} reload={load}
        onCreated={(c) => { setPicked(c.id); setRenaming(false) }} />
    </Screen>
  )
}
