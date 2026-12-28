import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton, goBack, toolBack } from '../components/BackButton'
import { HeaderMenu } from '../components/HeaderMenu'
import { Sheet, Toggle } from '../components/Sheet'
import { Avatar } from '../components/Avatar'
import { LimitedInput } from '../components/LimitedInput'
import { DatePicker, dateLabel } from '../components/DatePicker'
import { InfoDot } from '../components/InfoDot'
import { ask, notify } from '../components/Dialog'
import { IconClose, IconGift, IconMail, IconPlus, IconTrash } from '../components/Icons'
import { OfflineBanner, OfflineLocked } from '../components/OfflineLocked'
import { supabase, errMsg, type Profile, type Santa, type SantaGuest, type SantaMail, type SantaPlayer, liveChannel, onResubscribe } from '../lib/supabase'
import { readCache, writeCache, useOnResume, useOnline } from '../lib/network'
import { useMe } from '../lib/auth'
import { exclusionRows, type Exclusion } from '../lib/santa'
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
  const [guests, setGuests] = useState<SantaGuest[]>(() => readCache<SantaGuest[]>(`santa-guests:${id}`, []))
  // organisateur seulement (le serveur ne renvoie rien aux autres) : adresses, état des mails et exclusions
  const [mails, setMails] = useState<SantaMail[]>([])
  const [exclusions, setExclusions] = useState<Exclusion[]>([])
  const [guestOpen, setGuestOpen] = useState(false)
  const [guest, setGuest] = useState({ name: '', email: '' })
  const [mailTo, setMailTo] = useState<{ id: string; email: string } | null>(null)
  const [excl, setExcl] = useState<{ a: string; b: string; both: boolean } | null>(null)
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
  const nameOf = (uid: string) => (uid === me ? 'Moi' : guests.find((g) => g.id === uid)?.name ?? profileOf(uid)?.display_name ?? '…')

  const load = () => {
    supabase.from('santas').select('*').eq('id', id).maybeSingle().then(({ data, error }) => {
      if (data) { setSanta(data); writeCache(`santa:${id}`, data); setMissing(false) } else if (!error) setMissing(true)
      if (data?.conversation_id) supabase.from('members').select('role').eq('conversation_id', data.conversation_id).eq('user_id', me).maybeSingle()
        .then(({ data: m }) => setRole(m?.role ?? null))
    })
    supabase.from('santa_players').select('santa_id, user_id, wish').eq('santa_id', id).order('at').then(({ data }) => {
      if (data) { setPlayers(data); writeCache(`santa-players:${id}`, data) }
    })
    supabase.from('santa_guests').select('id, santa_id, name').eq('santa_id', id).order('at').then(({ data }) => {
      if (data) { setGuests(data); writeCache(`santa-guests:${id}`, data) }
    })
    supabase.from('santa_guest_mails').select('guest_id, email, status, error').eq('santa_id', id).then(({ data }) => { if (data) setMails(data as SantaMail[]) })
    supabase.from('santa_exclusions').select('giver, receiver').eq('santa_id', id).then(({ data }) => { if (data) setExclusions(data) })
    supabase.from('santa_pairs').select('receiver, receiver_guest').eq('santa_id', id).eq('giver', me).maybeSingle()
      .then(({ data, error }) => { if (!error) setTarget(data?.receiver ?? data?.receiver_guest ?? null) })
  }
  useEffect(() => {
    load()
    const ch = liveChannel(`santa-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'santa_players', filter: `santa_id=eq.${id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'santa_guests', filter: `santa_id=eq.${id}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'santa_guest_mails', filter: `santa_id=eq.${id}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'santas', filter: `id=eq.${id}` }, load)
      .subscribe(onResubscribe(load))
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

  const count = players.length + guests.length
  const everyone = [...players.map((p) => p.user_id), ...guests.map((g) => g.id)]

  const run = async (fn: () => PromiseLike<{ error: unknown }>) => {
    setBusy(true)
    try { const { error } = await fn(); if (error) notify(errMsg(error)); load(); return !error } finally { setBusy(false) }
  }
  const join = (uid: string) => run(() => supabase.from('santa_players').insert({ santa_id: id, user_id: uid }))
  const leave = async (uid: string) => {
    if (uid !== me && !(await ask(`Retirer ${nameOf(uid)} du tirage ?`))) return
    run(() => supabase.from('santa_players').delete().eq('santa_id', id).eq('user_id', uid))
  }
  const addGuest = async () => {
    if (await run(() => supabase.rpc('add_santa_guest', { s: id, guest_name: guest.name, guest_email: guest.email }))) { setGuestOpen(false); setGuest({ name: '', email: '' }) }
  }
  const removeGuest = async (g: SantaGuest) => {
    if (!(await ask(`Retirer ${g.name} du tirage ?`))) return
    run(() => supabase.from('santa_guests').delete().eq('id', g.id))
  }
  const resend = async () => {
    if (mailTo && await run(() => supabase.rpc('resend_santa_mail', { g: mailTo.id, new_email: mailTo.email }))) setMailTo(null)
  }
  const addExclusion = async () => {
    if (!excl) return
    const rows = [{ santa_id: id, giver: excl.a, receiver: excl.b }, ...(excl.both ? [{ santa_id: id, giver: excl.b, receiver: excl.a }] : [])]
    if (await run(() => supabase.from('santa_exclusions').upsert(rows, { onConflict: 'santa_id,giver,receiver', ignoreDuplicates: true }))) setExcl(null)
  }
  const removeExclusion = (r: Exclusion & { both: boolean }) => run(() => supabase.from('santa_exclusions').delete().eq('santa_id', id)
    .in('giver', r.both ? [r.giver, r.receiver] : [r.giver]).in('receiver', r.both ? [r.giver, r.receiver] : [r.receiver]))
  const draw = async () => {
    const byMail = guests.length ? ` ${guests.length > 1 ? `${guests.length} personnes recevront` : `${guests[0].name} recevra`} un mail tout de suite.` : ''
    if (!(await ask(`Lancer le tirage entre ${count} participants ? Chacun découvrira en secret à qui il offre un cadeau.${byMail}`))) return
    run(() => supabase.rpc('draw_santa', { s: id }))
  }
  const undraw = async () => {
    if (!(await ask("Annuler le tirage ? Les cibles de chacun seront effacées : il faudra le refaire, et chacun aura une nouvelle personne." + (guests.length ? ' Les mails déjà envoyés ne compteront plus : un nouveau partira au prochain tirage.' : '')))) return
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

  const mailState = (m?: SantaMail) => !m?.status ? null : m.status === 'sent' ? '✅ Mail envoyé' : m.status === 'pending' ? '⏳ Envoi du mail…' : `⚠️ Mail pas envoyé : ${m.error ?? 'erreur'}`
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
            <span className="muted">{drawn ? '🎁 Tirage fait' : `⏳ ${count} participant${count > 1 ? 's' : ''}, tirage pas encore fait`}</span>
          </span>
        </button>

        {drawn && (mine ? (
          <button className={`card santa-target${reveal ? ' on' : ''}`} onClick={() => setReveal(!reveal)}>
            {target === undefined ? <span className="muted">{ro ? 'Hors ligne : ta cible ne s’affiche qu’avec du réseau (elle n’est jamais gardée sur le téléphone).' : '…'}</span> : !target ? <span className="muted">Pas de cible pour toi : tu as rejoint après le tirage.</span>
              : reveal ? <>
                <small>Tu offres un cadeau à</small>
                <Avatar name={nameOf(target)} url={receiver?.avatar_url} size={64} />
                <b>{nameOf(target)}</b>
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

        <div className="section-title">Participants ({count})</div>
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
          {guests.map((g) => {
            const mail = mails.find((m) => m.guest_id === g.id)
            return <div key={g.id} className="settings-row event-person">
              <Avatar name={g.name} size={32} />
              <span className="santa-who">{g.name}<small className="muted">✉️ {organizer && mail ? mail.email : 'Par mail'}</small>
                {organizer && drawn && mailState(mail) && <small className="muted">{mailState(mail)}</small>}</span>
              {organizer && !ro && (drawn
                ? <button className="link-btn" disabled={busy} onClick={() => setMailTo({ id: g.id, email: mail?.email ?? '' })}>Renvoyer</button>
                : <button className="icon-btn" disabled={busy} onClick={() => removeGuest(g)} aria-label={`Retirer ${g.name}`}><IconClose /></button>)}
            </div>
          })}
          {organizer && !drawn && !ro && <button className="settings-row" onClick={() => setGuestOpen(true)}>
            <IconMail size={20} /><span>Ajouter quelqu'un sans l'appli</span></button>}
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

        {organizer && !drawn && !ro && count > 1 && <>
          <div className="section-title">Exclusions <InfoDot text="Pour qu'un couple ou des proches ne se tirent pas au sort. Toi seul vois cette liste." /></div>
          <div className="list-card">
            {exclusionRows(exclusions).map((r) => <div key={`${r.giver}${r.receiver}`} className="settings-row event-person">
              <span className="santa-who">{nameOf(r.giver)} {r.both ? '⇄' : '→'} {nameOf(r.receiver)}
                <small className="muted">{r.both ? 'Ne peuvent pas se tirer l’un l’autre' : `Ne peut pas tirer ${r.receiver === me ? 'mon nom' : nameOf(r.receiver)}`}</small></span>
              <button className="icon-btn" disabled={busy} onClick={() => removeExclusion(r)} aria-label="Retirer l'exclusion"><IconClose /></button>
            </div>)}
            <button className="settings-row" onClick={() => setExcl({ a: '', b: '', both: true })}><IconPlus size={20} /><span>Ajouter une exclusion</span></button>
          </div>
        </>}

        {organizer && !ro && (!drawn
          ? <>
            <button className="btn primary wide santa-draw" disabled={busy || count < 3} onClick={draw}>🎲 Lancer le tirage</button>
            {count < 3 && <p className="muted small help">Il faut au moins 3 participants.</p>}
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

      <Sheet open={guestOpen} onClose={() => setGuestOpen(false)} title="Ajouter quelqu'un sans l'appli" form autoFocus>
        <LimitedInput placeholder="Prénom" value={guest.name} max={40} onChange={(e) => setGuest({ ...guest, name: e.target.value })} />
        <LimitedInput placeholder="Adresse mail" type="email" inputMode="email" autoCapitalize="none" value={guest.email} max={254} onChange={(e) => setGuest({ ...guest, email: e.target.value })} />
        <p className="muted small">Au tirage, cette personne recevra un mail avec le nom de celle à qui elle offre un cadeau.</p>
        <button className="btn primary wide" disabled={busy || !guest.name.trim() || !guest.email.includes('@')} onClick={addGuest}>Ajouter</button>
      </Sheet>

      <Sheet open={!!mailTo} onClose={() => setMailTo(null)} title={`Renvoyer le mail à ${mailTo ? nameOf(mailTo.id) : ''}`} form>
        <LimitedInput placeholder="Adresse mail" type="email" inputMode="email" autoCapitalize="none" value={mailTo?.email ?? ''} max={254} onChange={(e) => setMailTo(mailTo && { ...mailTo, email: e.target.value })} />
        <p className="muted small">Corrige l'adresse si besoin. Le résultat du tirage ne change pas.</p>
        <button className="btn primary wide" disabled={busy || !mailTo?.email.includes('@')} onClick={resend}>Renvoyer</button>
      </Sheet>

      <Sheet open={!!excl} onClose={() => setExcl(null)} title="Ajouter une exclusion" form>
        {excl && <>
          {(['a', 'b'] as const).map((k) => <label key={k} className="santa-pick"><span>{k === 'a' ? 'Cette personne' : 'ne peut pas tirer'}</span>
            <select value={excl[k]} onChange={(e) => setExcl({ ...excl, [k]: e.target.value })}>
              <option value="" disabled>Choisir…</option>
              {everyone.filter((u) => u !== excl[k === 'a' ? 'b' : 'a']).map((u) => <option key={u} value={u}>{nameOf(u)}</option>)}
            </select></label>)}
          <Toggle label="Dans les deux sens" checked={excl.both} onChange={(both) => setExcl({ ...excl, both })} />
          <button className="btn primary wide" disabled={busy || !excl.a || !excl.b} onClick={addExclusion}>Ajouter</button>
        </>}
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
