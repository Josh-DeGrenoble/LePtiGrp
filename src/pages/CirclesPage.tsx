import { HeaderMenu } from '../components/HeaderMenu'
import { BackButton, goBack } from '../components/BackButton'
import { LimitedInput } from '../components/LimitedInput'
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useNavigate } from 'react-router-dom'
import { useBackClose } from '../lib/backClose'
import { useOnline } from '../lib/network'
import { norm } from '../lib/format'
import { loadFriends, cachedFriends, TAG_COLORS, type Circle, type FriendWithTags } from '../lib/friends'
import { textOn } from '../lib/accent'
import { Screen } from '../components/Layout'
import { Avatar } from '../components/Avatar'
import { CircleSheets } from '../components/Circles'
import { EmptyState } from '../components/EmptyState'
import { IconPencil, IconPlus, IconShare, IconUsers } from '../components/Icons'
import { ask, notify } from '../components/Dialog'

/** Modifs du cercle `id` pas encore enregistrées */
type Draft = { id: string; name: string; color: string; ids: string[] }

/**
 * Page Cercles : barre des cercles dont je suis membre, puis réglages du cercle choisi (nom, couleur, invitation)
 * et mes amis avec recherche. Toucher un ami le coche ou le décoche. Rien ne part avant
 * « Enregistrer » (choix de Jo, 29/12) : tout vaut pour tous les membres.
 */
export default function CirclesPage() {
  const me = useAuth().profile?.id
  const [{ friends, tags, circles }, setData] = useState(cachedFriends)
  const [picked, setPicked] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  const [inviting, setInviting] = useState<Circle | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const online = useOnline()
  const nav = useNavigate()

  const load = useCallback(async () => {
    try { setData(await loadFriends()) } catch (e) { notify(errMsg(e)) }
  }, [])
  useEffect(() => { load() }, [load])

  // même ordre (et mêmes cercles) que les pastilles des amis
  const mine = tags.map((t) => circles.find((c) => c.id === t.id)!)
  const circle = mine.find((c) => c.id === picked) ?? mine[0] ?? null

  // Ce qui est à l'écran : le cercle, avec mes modifs pas encore enregistrées
  const saved = { name: circle?.name ?? '', color: circle?.color ?? '', ids: circle?.member_ids ?? [] }
  const view = draft && draft.id === circle?.id ? draft : saved
  const name = view.name.trim()
  const added = view.ids.filter((x) => !saved.ids.includes(x))
  const removed = saved.ids.filter((x) => !view.ids.includes(x))
  const dirty = name !== saved.name || view.color !== saved.color || added.length > 0 || removed.length > 0

  // Sens de l'animation : le nouveau cercle arrive du côté où il se trouve dans la barre
  const prevIdx = useRef(0)
  const idx = circle ? mine.indexOf(circle) : 0
  const dir = idx >= prevIdx.current ? 'right' : 'left'
  useEffect(() => { prevIdx.current = idx }, [idx])
  const select = async (id: string, el: HTMLElement) => {
    if (id === circle.id || !(await guard())) return
    setPicked(id); setRenaming(false)
    el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }

  const edit = (patch: Partial<Draft>) => setDraft({ id: circle.id, name: view.name, color: view.color, ids: view.ids, ...patch })
  const toggle = (f: FriendWithTags) => edit({ ids: has(f) ? view.ids.filter((x) => x !== f.id) : [...view.ids, f.id] })

  /** Modifs en attente : on demande avant de les perdre */
  const guard = async () => {
    if (lock.current) return false // enregistrement en cours
    if (!dirty) return true
    const ok = await ask(`Abandonner tes modifications sur « ${circle.name} » ?`)
    if (ok) { setDraft(null); setRenaming(false) }
    return ok
  }
  useBackClose(dirty, async () => { if (await guard()) goBack(nav, '/friends') })

  /** Une étape refusée arrête tout : le brouillon reste, et « Enregistrer » ne refait que ce qui manque */
  const save = async () => {
    if (lock.current) return
    lock.current = true; setBusy(true); setRenaming(false)
    const call = async (fn: string, args: Record<string, unknown>) => {
      const { data, error } = await supabase.rpc(fn, { circle: circle.id, ...args })
      if (error) throw error
      return data as unknown
    }
    let links = 0
    try {
      if (name !== circle.name) await call('rename_circle', { circle_name: name })
      if (view.color !== circle.color) await call('set_circle_color', { circle_color: view.color })
      for (const who of removed) await call('circle_remove', { who })
      for (const who of added) links += Number(await call('circle_add', { who })) || 0
      setData(await loadFriends())
      setDraft(null)
      if (links) notify(`Cercle enregistré : ${links} ${links > 1 ? 'nouvelles amitiés' : 'nouvelle amitié'} entre ses membres.`)
    } catch (e) { notify(errMsg(e)); if (navigator.onLine) await load() }
    lock.current = false; setBusy(false)
  }

  /** Quitter ou supprimer : tout de suite, après confirmation */
  const drop = async (fn: string, args: Record<string, unknown>) => {
    const { error } = await supabase.rpc(fn, { circle: circle.id, ...args })
    if (error) return notify(errMsg(error))
    setDraft(null); setRenaming(false)
    await load()
  }
  const leave = async () => {
    if (await ask(`Quitter le cercle « ${circle.name} » ? Tes amis restent tes amis.`)) drop('circle_remove', { who: me })
  }
  const remove = async () => {
    if (await ask(`Supprimer le cercle « ${circle.name} » pour tout le monde ? Les amitiés déjà créées restent.`)) drop('delete_circle', {})
  }

  const has = (f: FriendWithTags) => view.ids.includes(f.id)
  const shown = friends.filter((f) => norm(f.display_name).includes(norm(search.trim())))
  // rangés d'après ce qui est enregistré : cocher ne fait pas sauter les lignes
  const inside = shown.filter((f) => saved.ids.includes(f.id))
  const others = shown.filter((f) => !saved.ids.includes(f.id))
  // membres qui ne sont pas mes amis : comptés, pas affichés
  const hidden = circle ? Math.max(0, circle.members - circle.member_ids.length) : 0

  const row = (f: FriendWithTags, i: number) => {
    const on = has(f)
    return (
      <button key={f.id} className={`tag-friend${on ? ' on' : ''}`} onClick={() => toggle(f)} aria-pressed={on} disabled={busy}
        data-i={Math.min(i, 12)}
        style={on ? { background: view.color + '22' } : undefined}>
        <Avatar name={f.display_name} url={f.avatar_url} size={36} />
        <span>{f.display_name}</span>
        <span className="tag-dot" style={on ? { background: view.color, borderColor: view.color } : undefined} />
      </button>
    )
  }

  return (
    <Screen header={<>
      <BackButton to="/friends" guard={guard} />
      <h1>Cercles d'amis</h1>
      {dirty ? <span className="icon-btn" /> : <HeaderMenu />}
    </>} footer={dirty && <div className="footer-bar circle-save">
      <button className="btn" disabled={busy} onClick={() => { setDraft(null); setRenaming(false) }}>Annuler</button>
      <button className="btn primary" disabled={busy || !name || !online} onClick={save}>{busy ? 'Enregistrement…' : online ? 'Enregistrer' : 'Pas de réseau'}</button>
    </div>}>
      {circle && <div className="tag-bar">
        {mine.map((c) => (
          <button key={c.id} className={`tag-tab${c === circle ? ' on' : ''}`} onClick={(e) => select(c.id, e.currentTarget)} aria-pressed={c === circle}
            style={c === circle ? { background: c.color, borderColor: c.color, color: textOn(c.color) } : { color: c.color, borderColor: c.color }}>
            <span className="tag-tab-name">{c.name}</span><small>{c.members}</small>
          </button>
        ))}
        <button className="tag-tab new" onClick={async () => { if (await guard()) setCreating(true) }} aria-label="Nouveau cercle"><IconPlus size={16} /></button>
      </div>}

      {!circle ? <EmptyState icon={<IconUsers size={34} />} title="Pas encore de cercle" text="Famille, ski, boulot… Dans un cercle, tout le monde devient ami, et sa couleur s'affiche sur tes amis."
        action={<button className="btn primary" onClick={() => setCreating(true)}>Créer un cercle</button>} /> : <>
        <div className={`tag-settings slide-${dir}`} key={`s-${circle.id}`} style={{ '--bar': view.color } as React.CSSProperties}>
          {renaming ? (
            <LimitedInput className="title-input" value={view.name} disabled={busy} max={40} autoFocus onFocus={(e) => e.target.select()}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { edit({ name: circle.name }); setRenaming(false) } }}
              onChange={(e) => edit({ name: e.target.value })}
              onBlur={() => { if (!name) edit({ name: circle.name }); setRenaming(false) }} />
          ) : (
            <button className="title-edit" disabled={busy} onClick={() => setRenaming(true)} style={{ color: view.color }}>
              <span>{view.name}</span><IconPencil />
            </button>
          )}
          <button className="btn small" onClick={() => setInviting(circle)}><IconShare size={16} /> Inviter</button>
          <div className="colors small-colors">
            {TAG_COLORS.map((c) => (
              <button key={c} className={`color${c === view.color ? ' on' : ''}`} style={{ background: c }} disabled={busy} onClick={() => edit({ color: c })} aria-label={c} />
            ))}
          </div>
          <div className="circle-links">
            <button className="link small" disabled={busy} onClick={leave}>Quitter</button>
            <button className="link danger small" disabled={busy} onClick={remove}>Supprimer</button>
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
