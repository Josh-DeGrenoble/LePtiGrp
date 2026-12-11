import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton, goBack, toolBack } from '../components/BackButton'
import { HeaderMenu } from '../components/HeaderMenu'
import { Sheet } from '../components/Sheet'
import { Avatar } from '../components/Avatar'
import { LimitedInput } from '../components/LimitedInput'
import { DatePicker, dateLabel } from '../components/DatePicker'
import { ask, notify } from '../components/Dialog'
import { IconClose, IconGift, IconPlus, IconTrash } from '../components/Icons'
import { OfflineBanner, OfflineLocked } from '../components/OfflineLocked'
import { supabase, errMsg, type Profile, type Santa, type SantaPlayer, liveChannel } from '../lib/supabase'
import { readCache, writeCache, useOnResume, useOnline } from '../lib/network'
import { useMe } from '../lib/auth'
import { eventWhen, forgetTool, usePeople, useGhosts } from '../lib/tools'

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
type Fields = { title: string; budget: string; day: Date | null }

/**
 * Père Noël secret : qui participe, les idées de cadeau de chacun, et après le tirage (fait par le serveur)
 * la personne à qui j'offre un cadeau. Personne d'autre ne peut la voir, même pas l'organisateur.
 */
export default function SantaPage() {
  const { id = '' } = useParams()
  const me = useMe()
  const nav = useNavigate()
  const from = (useLocation().state as { from?: string } | null)?.from
  const [santa, setSanta] = useState<Santa | null>(() => readCache<Santa | null>(`santa:${id}`, null))
  const [players, setPlayers] = useState<SantaPlayer[]>(() => readCache<SantaPlayer[]>(`santa-players:${id}`, []))
  // ma cible : jamais mise en cache sur le téléphone (quelqu'un qui l'emprunte ne la verrait pas hors ligne non plus)
  const [target, setTarget] = useState<string | null | undefined>(undefined)  // undefined = pas encore lu
  const [role, setRole] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [wishOpen, setWishOpen] = useState(false)
  const [wish, setWish] = useState('')
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<Fields>({ title: '', budget: '', day: null })
  const online = useOnline()
  const backTo = toolBack(from, santa?.conversation_id)
  const people = usePeople(santa)
  const ghosts = useGhosts(people, players.map((p) => p.user_id))
  const profileOf = (uid: string): Profile | undefined => [...people, ...ghosts].find((p) => p.id === uid)
  const nameOf = (uid: string) => (uid === me ? 'Moi' : profileOf(uid)?.display_name ?? '…')

  const load = () => {
    supabase.from('santas').select('*').eq('id', id).maybeSingle().then(({ data }) => {
      if (data) { setSanta(data); writeCache(`santa:${id}`, data) } else if (navigator.onLine) setMissing(true)
      if (data?.conversation_id) supabase.from('members').select('role').eq('conversation_id', data.conversation_id).eq('user_id', me).maybeSingle()
        .then(({ data: m }) => setRole(m?.role ?? null))
    })
    supabase.from('santa_players').select('santa_id, user_id, wish').eq('santa_id', id).order('at').then(({ data }) => {
      if (data) { setPlayers(data); writeCache(`santa-players:${id}`, data) }
    })
    supabase.from('santa_pairs').select('receiver').eq('santa_id', id).maybeSingle().then(({ data }) => setTarget(data?.receiver ?? null))
  }
  useEffect(() => {
    load()
    const ch = liveChannel(`santa-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'santa_players', filter: `santa_id=eq.${id}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'santas', filter: `id=eq.${id}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useOnResume(load)

  // sans réseau : lecture seule (participants et idées de cadeau tels que gardés sur le téléphone)
  const ro = !online
  const drawn = !!santa?.drawn_at
  const organizer = !!santa && (santa.owner_id === me || role === 'super_admin')
  const mine = players.find((p) => p.user_id === me)
  const playing = new Set(players.map((p) => p.user_id))
  const outside = people.filter((p) => !playing.has(p.id))

  const run = async (fn: () => PromiseLike<{ error: unknown }>) => {
    setBusy(true)
    try { const { error } = await fn(); if (error) notify(errMsg(error)); load() } finally { setBusy(false) }
  }
  const join = (uid: string) => run(() => supabase.from('santa_players').insert({ santa_id: id, user_id: uid }))
  const leave = async (uid: string) => {
    if (uid !== me && !(await ask(`Retirer ${nameOf(uid)} du tirage ?`))) return
    run(() => supabase.from('santa_players').delete().eq('santa_id', id).eq('user_id', uid))
  }
  const draw = async () => {
    if (!(await ask(`Lancer le tirage entre ${players.length} participants ? Chacun découvrira en secret à qui il offre un cadeau.`))) return
    run(() => supabase.rpc('draw_santa', { s: id }))
  }
  const undraw = async () => {
    if (!(await ask("Annuler le tirage ? Les cibles de chacun seront effacées : il faudra le refaire, et chacun aura une nouvelle personne."))) return
    setReveal(false)
    run(() => supabase.rpc('reset_santa', { s: id }))
  }
  const saveWish = async () => {
    const w = wish.trim() || null
    setPlayers((ps) => ps.map((p) => (p.user_id === me ? { ...p, wish: w } : p)))
    setWishOpen(false)
    const { error } = await supabase.from('santa_players').update({ wish: w }).eq('santa_id', id).eq('user_id', me)
    if (error) { notify(errMsg(error)); load() }
  }
  const startEdit = () => {
    if (!santa) return
    setForm({ title: santa.title, budget: santa.budget ?? '', day: santa.exchange_day ? new Date(`${santa.exchange_day}T00:00:00`) : null })
    setEditing(true)
  }
  const save = async () => {
    const patch = { title: form.title.trim(), budget: form.budget.trim() || null, exchange_day: form.day && ymd(form.day) }
    const { error } = await supabase.from('santas').update(patch).eq('id', id)
    if (error) return notify(errMsg(error))
    setSanta((s) => { const n = s && { ...s, ...patch }; writeCache(`santa:${id}`, n); return n }); setEditing(false)
  }
  const destroy = async () => {
    if (!(await ask('Supprimer ce Père Noël secret pour tout le monde ?'))) return
    const { error } = await supabase.from('santas').delete().eq('id', id)
    if (error) return notify(errMsg(error))
    forgetTool('santa', id)
    goBack(nav, backTo)
  }

  const receiver = target ? profileOf(target) : undefined
  const receiverWish = target ? players.find((p) => p.user_id === target)?.wish : null

  return (
    <Screen header={<><BackButton to={backTo} /><h1>Père Noël secret</h1><HeaderMenu convId={santa?.conversation_id ?? undefined} /></>}>
      {missing ? <p className="empty">Ce Père Noël secret n'existe plus ou tu n'y as plus accès.</p> : !online && !santa ? <OfflineLocked /> : santa && <>
        {ro && <OfflineBanner />}
        <button className="card event-head" onClick={ro ? undefined : startEdit}>
          <span className="event-head-icon"><IconGift size={22} /></span>
          <span>
            <b>{santa.title}</b>
            {santa.budget && <span className="muted">💶 Budget : {santa.budget}</span>}
            {santa.exchange_day && <span className="muted">📅 Échange : {eventWhen(santa.exchange_day, null, { weekday: 'long', day: 'numeric', month: 'long' })}</span>}
            <span className="muted">{drawn ? '🎁 Tirage fait' : `⏳ ${players.length} participant${players.length > 1 ? 's' : ''}, tirage pas encore fait`}</span>
          </span>
        </button>

        {drawn && (mine ? (
          <button className={`card santa-target${reveal ? ' on' : ''}`} onClick={() => setReveal(!reveal)}>
            {target === undefined ? <span className="muted">{ro ? 'Hors ligne : ta cible ne s’affiche qu’avec du réseau (elle n’est jamais gardée sur le téléphone).' : '…'}</span> : !target ? <span className="muted">Pas de cible pour toi : tu as rejoint après le tirage.</span>
              : reveal ? <>
                <small>Tu offres un cadeau à</small>
                <Avatar name={receiver?.display_name ?? '?'} url={receiver?.avatar_url} size={64} />
                <b>{receiver?.display_name ?? '…'}</b>
                {receiverWish ? <p className="santa-wish">💡 {receiverWish}</p> : <p className="muted small">Pas encore d'idée de cadeau.</p>}
                <small className="muted">Touche pour cacher</small>
              </> : <>
                <span className="santa-gift">🎁</span>
                <b>Découvre à qui tu offres un cadeau</b>
                <small className="muted">Touche pour révéler (à l'abri des regards 🤫)</small>
              </>}
          </button>
        ) : <p className="muted small help">Tu ne participes pas à ce tirage.</p>)}

        {mine && <button className="card santa-mywish" onClick={() => { if (ro) return; setWish(mine.wish ?? ''); setWishOpen(true) }}>
          <b>Mes idées de cadeau</b>
          <span className={mine.wish ? '' : 'muted'}>{mine.wish ?? 'Aide ton Père Noël secret : écris ce qui te ferait plaisir.'}</span>
        </button>}

        {!drawn && !mine && !ro && <button className="btn primary wide" disabled={busy} onClick={() => join(me)}>🎅 Je participe</button>}

        <div className="section-title">Participants ({players.length})</div>
        <div className="list-card">
          {players.map((p) => {
            const prof = profileOf(p.user_id)
            return <div key={p.user_id} className="settings-row event-person">
              <Avatar name={prof?.display_name ?? '?'} url={prof?.avatar_url} size={32} />
              <span className="santa-who">{nameOf(p.user_id)}{p.wish && <small className="muted">💡 {p.wish}</small>}</span>
              {!drawn && !ro && (organizer || p.user_id === me) && <button className="icon-btn" disabled={busy} onClick={() => leave(p.user_id)}
                aria-label={p.user_id === me ? 'Je ne participe plus' : 'Retirer'}><IconClose /></button>}
            </div>
          })}
        </div>

        {!drawn && !ro && organizer && outside.length > 0 && <>
          <div className="section-title">Ne participent pas</div>
          <div className="list-card">
            {outside.map((p) => <div key={p.id} className="settings-row event-person">
              <Avatar name={p.display_name} url={p.avatar_url} size={32} />
              <span className="santa-who">{p.id === me ? 'Moi' : p.display_name}</span>
              <button className="icon-btn" disabled={busy} onClick={() => join(p.id)} aria-label="Ajouter"><IconPlus size={20} /></button>
            </div>)}
          </div>
        </>}

        {organizer && !ro && (!drawn
          ? <>
            <button className="btn primary wide santa-draw" disabled={busy || players.length < 3} onClick={draw}>🎲 Lancer le tirage</button>
            {players.length < 3 && <p className="muted small help">Il faut au moins 3 participants.</p>}
          </>
          : <button className="btn wide santa-draw" disabled={busy} onClick={undraw}>↺ Annuler le tirage</button>)}
        {!organizer && !drawn && <p className="muted small help">L'organisateur lancera le tirage quand tout le monde sera là.</p>}

        {santa.conversation_id && <button className="btn wide" onClick={() => nav(`/c/${santa.conversation_id}`)}>Voir dans la conversation</button>}
        {!ro && <button className="settings-row danger note-delete" onClick={destroy}><IconTrash /><span>Supprimer le Père Noël secret</span></button>}
      </>}

      <Sheet open={wishOpen} onClose={() => setWishOpen(false)} title="Mes idées de cadeau" form autoFocus>
        <textarea className="santa-wish-input" rows={4} maxLength={300} value={wish} placeholder="Ex. : un livre de cuisine, des chaussettes rigolotes…"
          onChange={(e) => setWish(e.target.value.slice(0, 300))} />
        <button className="btn primary wide" onClick={saveWish}>Enregistrer</button>
      </Sheet>

      <Sheet open={editing} onClose={() => setEditing(false)} title="Modifier" form>
        <LimitedInput placeholder="Nom" value={form.title} max={60} onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <LimitedInput placeholder="Budget (ex. : 20 €)" value={form.budget} max={30} onChange={(e) => setForm({ ...form, budget: e.target.value })} />
        <div className="section-title">Échange des cadeaux {form.day ? `: ${dateLabel(form.day)}` : ''}
          {form.day && <button type="button" className="link-btn" onClick={() => setForm({ ...form, day: null })}> (retirer)</button>}</div>
        <DatePicker value={form.day ? [form.day] : []} onChange={(d) => setForm({ ...form, day: d[0] ?? null })} max={1} single />
        <button className="btn primary wide" disabled={!form.title.trim()} onClick={save}>Enregistrer</button>
      </Sheet>
    </Screen>
  )
}
