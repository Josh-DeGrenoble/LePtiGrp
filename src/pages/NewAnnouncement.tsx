import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton, goBack } from '../components/BackButton'
import { Avatar } from '../components/Avatar'
import { FullSheet } from '../components/FullSheet'
import { AnnouncementCard, annIcon } from '../components/AnnouncementCard'
import { TagChip } from '../components/TagChip'
import { notify } from '../components/Dialog'
import { IconCheck, IconClip, IconClose, IconImage, IconPhone, IconSearch, IconTag, IconUsers } from '../components/Icons'
import { useIsAdmin } from '../lib/admin'
import { useBackClose } from '../lib/backClose'
import { ANN_FILE_MAX, ANN_FILES, APK, announcementType, byPhone, countLabel, recipients, removeAnnFiles, uploadAnnFile, inCircles, type AdminUser, type AnnFile, type Mode, type Phones } from '../lib/announcements'
import { cleanName, fileSize } from '../lib/eventFiles'
import { cachedFriends, loadFriends } from '../lib/friends'
import { norm } from '../lib/format'
import { readCache, useOnline, writeCache } from '../lib/network'
import { supabase, errMsg } from '../lib/supabase'

/** `up` : déjà dans le stockage (test envoyé) */
type Draft = { key: string; file: File; m: string; up?: AnnFile }
const DRAFT = 'announce-draft'
const PHONES: { k: keyof Phones; label: string }[] = [{ k: 'android', label: '🤖 Android' }, { k: 'iphone', label: '🍏 iPhone' }]
const MODES: { k: Mode; label: string }[] = [{ k: 'all', label: 'Tous' }, { k: 'circle', label: 'Par cercle' }, { k: 'pick', label: 'Choisir' }]

/** Admin : écrire une annonce, choisir à qui, vérifier l'aperçu, puis envoyer */
export default function NewAnnouncement() {
  const admin = useIsAdmin(), online = useOnline(), nav = useNavigate()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [{ friends, tags }, setFriends] = useState(cachedFriends)
  const [ph, setPh] = useState<Phones>({ android: true, iphone: true })
  const [mode, setMode] = useState<Mode>('all')
  const [circleIds, setCircleIds] = useState<string[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [text, setText] = useState(() => readCache(DRAFT, { title: '', body: '' }))
  const [files, setFiles] = useState<Draft[]>([])
  const [sheet, setSheet] = useState<'pick' | 'see' | 'preview' | null>(null)
  const id = useRef(crypto.randomUUID())  // le même à chaque essai : un envoi répété ne part pas deux fois

  useEffect(() => {
    supabase.rpc('admin_users').then(({ data, error }) => { if (error) notify(errMsg(error)); else setUsers((data as AdminUser[]) ?? []) })
    loadFriends().then(setFriends).catch(() => {})
  }, [])
  const write = (patch: Partial<typeof text>) => { const t = { ...text, ...patch }; setText(t); writeCache(DRAFT, t) }

  const tagged = useMemo(() => inCircles(friends, circleIds), [friends, circleIds])
  const to = recipients(users, ph, mode, tagged, picked)
  const count = countLabel(to)
  const hasApk = files.some((f) => f.m === APK)
  // au moins un téléphone reste coché
  const flipPhone = (k: keyof Phones) => { const n = { ...ph, [k]: !ph[k] }; if (n.android || n.iphone) setPh(n) }
  const flip = (l: string[], x: string) => (l.includes(x) ? l.filter((y) => y !== x) : [...l, x])

  const add = async (list: FileList | null) => {
    const next = [...files]
    for (const file of Array.from(list ?? [])) {
      if (next.length >= ANN_FILES) { notify(`${ANN_FILES} fichiers maximum.`); break }
      const m = await announcementType(file)
      if (!file.size || !m) { notify(`« ${file.name} » n'est pas accepté. Formats possibles : .apk, PDF, image, billet Wallet ou texte.`); continue }
      if (file.size > ANN_FILE_MAX) { notify(`« ${file.name} » est trop gros : 20 Mo maximum.`); continue }
      next.push({ key: crypto.randomUUID(), file, m })
    }
    setFiles(next)
  }
  // déjà envoyé avec un test : le test s'en sert encore, il sera effacé avec lui
  const drop = (key: string) => setFiles(files.filter((f) => f.key !== key))

  const target = [
    ph.android && ph.iphone ? 'Android et iPhone' : ph.android ? 'Android seulement' : 'iPhone seulement',
    mode === 'all' ? 'tous' : mode === 'circle' ? `cercles ${tags.filter((t) => circleIds.includes(t.id)).map((t) => t.name).join(', ')}` : 'personnes choisies',
  ]
  const send = async (test: boolean) => {
    const fresh: string[] = []
    try {
      const ups = [...files]
      for (let i = 0; i < ups.length; i++) if (!ups[i].up) { const up = await uploadAnnFile(ups[i].file, ups[i].m); fresh.push(up.p); ups[i] = { ...ups[i], up } }
      const { data, error } = await supabase.rpc('send_announcement', {
        p_id: test ? crypto.randomUUID() : id.current, p_title: text.title, p_body: text.body, p_files: ups.map((f) => f.up), p_to: to.map((u) => u.id),
        p_target: target.join(', ').slice(0, 200), p_test: test,
      })
      if (error) throw error
      const r = data as { sent: number; unused: string[] }
      removeAnnFiles(r.unused.filter((p) => !ups.some((f) => f.up!.p === p)))
      if (test) { setFiles(ups); notify('Test envoyé : regarde la conv « LePtiGrp » sur ton accueil.'); return }
      writeCache(DRAFT, { title: '', body: '' })
      notify(`Annonce envoyée à ${r.sent} personne${r.sent > 1 ? 's' : ''}.`)
      goBack(nav, '/admin')
    } catch (e) {
      // envoi peut-être arrivé malgré la coupure : on n'efface les fichiers que si le serveur a vraiment refusé
      if (navigator.onLine && (e as { code?: string }).code) removeAnnFiles(fresh)
      notify(errMsg(e))
    }
  }

  if (!admin) return <Screen header={<><BackButton to="/settings" /><h1>Annonce</h1><span className="icon-btn" /></>}><p className="empty">Réservé aux admins de l'appli.</p></Screen>
  return (
    <Screen header={<><BackButton to="/admin" /><h1>Nouvelle annonce</h1><span className="icon-btn" /></>}
      footer={<div className="footer-bar"><button className="btn primary ann-next" disabled={!text.title.trim() || !to.length || !online} onClick={() => setSheet('preview')}>
        {!online ? 'Pas de réseau' : 'Aperçu avant envoi'}</button></div>}>
      <div className="ann-new">
        <h2 className="sgroup-title">Téléphone</h2>
        <div className="ann-phones">{PHONES.map(({ k, label }) => <button key={k} type="button" className={ph[k] ? 'on' : ''} aria-pressed={ph[k]} onClick={() => flipPhone(k)}>
          <b>{label}</b><small>{users.filter((u) => u[k]).length}</small></button>)}</div>
        {ph.android && ph.iphone && <p className="muted small ann-hint">Les deux cochés = tout le monde</p>}

        <h2 className="sgroup-title">Destinataires</h2>
        <div className="segmented ann-mode">{MODES.map(({ k, label }) => <button key={k} type="button" className={mode === k ? 'on' : ''} aria-pressed={mode === k}
          onClick={() => { setMode(k); if (k === 'pick') setSheet('pick') }}>{label}</button>)}</div>
        {mode === 'circle' && (tags.length ? <div className="ann-tags">{tags.map((t) => <TagChip key={t.id} tag={t} filled={circleIds.includes(t.id)} onClick={() => setCircleIds(flip(circleIds, t.id))} />)}</div>
          : <p className="muted small ann-hint">Tu n'as pas encore de cercle (Amis &gt; Cercles).</p>)}
        <button type="button" className="ann-who" disabled={!to.length && mode !== 'pick'} onClick={() => setSheet(mode === 'pick' ? 'pick' : 'see')}>
          <span className="ann-stack">{to.slice(0, 4).map((u) => <Avatar key={u.id} name={u.display_name} url={u.avatar_url} size={28} />)}</span>
          <span><b>{to.length ? count.n : 'Personne pour l\'instant'}</b>{count.detail && ` : ${count.detail}`}</span>
          <span className="ann-see">{mode === 'pick' ? 'Choisir' : to.length ? 'Voir' : ''}</span>
        </button>

        <h2 className="sgroup-title">Message</h2>
        <input className="ann-title" placeholder="Titre" maxLength={80} value={text.title} onChange={(e) => write({ title: e.target.value })} />
        <textarea placeholder="Ton message (facultatif)" maxLength={4000} rows={4} value={text.body} onChange={(e) => write({ body: e.target.value })} />
        {files.map((f) => <div key={f.key} className="file-card ann-file"><span className="file-icon" aria-hidden>{annIcon(f.m)}</span>
          <span className="file-text"><b>{f.file.name}</b><small>{fileSize(f.file.size)}{f.m === APK ? ' · Appli Android' : ''}</small></span>
          <button type="button" className="icon-btn" onClick={() => drop(f.key)} aria-label={`Retirer ${f.file.name}`}><IconClose /></button></div>)}
        <div className="ann-add">
          <label><IconImage size={18} />Photo<input type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} /></label>
          {/* pas de filtre : Android grise les .apk quand accept est rempli ; le type est vérifié après */}
          <label><IconClip size={18} />Fichier<input type="file" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} /></label>
        </div>
        {hasApk && to.some((u) => u.iphone && !u.android) && <p className="ann-warn">⚠️ Un .apk ne s'installe pas sur iPhone.{' '}
          <button type="button" className="link-btn" onClick={() => setPh({ android: true, iphone: false })}>Envoyer aux Android seulement</button></p>}
      </div>

      <PeopleSheet open={sheet === 'pick'} onClose={() => setSheet(null)} users={byPhone(users, ph)} friends={friends} tags={tags} ph={ph} flipPhone={flipPhone}
        picked={picked} toggle={(u) => setPicked(flip(picked, u))} />
      <FullSheet open={sheet === 'see'} onClose={() => setSheet(null)} title={count.n} action={{ label: 'OK', onClick: () => setSheet(null) }}>
        <div className="conv-list">{to.map((u) => <PersonRow key={u.id} u={u} />)}</div>
      </FullSheet>
      {sheet === 'preview' && <Preview text={text} files={files} n={count.n} phones={target[0]} who={target[1]} onClose={() => setSheet(null)} onSend={send} />}
    </Screen>
  )
}

type Friends = ReturnType<typeof cachedFriends>
function PersonRow({ u, tags = [], on, onClick }: { u: AdminUser; tags?: Friends['tags']; on?: boolean; onClick?: () => void }) {
  const body = <>
    <Avatar name={u.display_name} url={u.avatar_url} size={42} />
    <span className="conv-main"><span className="conv-name">{u.display_name}</span>
      <span className="ann-meta">{u.android && '🤖 Android'}{u.android && u.iphone && ' · '}{u.iphone && '🍏 iPhone'}{!u.android && !u.iphone && 'Téléphone inconnu'}{tags.map((t) => <TagChip key={t.id} tag={t} />)}</span></span>
    {onClick && <span className={`ann-check${on ? ' on' : ''}`}>{on && <IconCheck size={15} />}</span>}
  </>
  return onClick ? <button type="button" className="conv-row" role="checkbox" aria-checked={on} onClick={onClick}>{body}</button> : <div className="conv-row">{body}</div>
}

/** Cocher des personnes : recherche, filtre par téléphone et par cercle */
function PeopleSheet({ open, onClose, users, friends, tags, ph, flipPhone, picked, toggle }: {
  open: boolean; onClose: () => void; users: AdminUser[]; friends: Friends['friends']; tags: Friends['tags']
  ph: Phones; flipPhone: (k: keyof Phones) => void; picked: string[]; toggle: (id: string) => void
}) {
  const [q, setQ] = useState('')
  const [only, setOnly] = useState<string[]>([])
  const tagged = inCircles(friends, only)
  const shown = users.filter((u) => norm(u.display_name).includes(norm(q.trim())) && (!only.length || tagged.has(u.id)))
  const n = users.filter((u) => picked.includes(u.id)).length
  return (
    <FullSheet open={open} onClose={onClose} title="Choisir" action={{ label: n ? `Valider (${n} personne${n > 1 ? 's' : ''})` : 'Valider', onClick: onClose }}>
      <label className="conv-search"><IconSearch /><input type="search" placeholder="Rechercher un utilisateur" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className="ann-tags">
        {PHONES.map(({ k, label }) => <button key={k} type="button" className={`chip quick${ph[k] ? ' on' : ''}`} aria-pressed={ph[k]} onClick={() => flipPhone(k)}>{label}</button>)}
        {tags.map((t) => <TagChip key={t.id} tag={t} filled={only.includes(t.id)} onClick={() => setOnly(only.includes(t.id) ? only.filter((x) => x !== t.id) : [...only, t.id])} />)}
      </div>
      {shown.length > 0 ? <div className="conv-list">{shown.map((u) => <PersonRow key={u.id} u={u} tags={friends.find((f) => f.id === u.id)?.tags} on={picked.includes(u.id)} onClick={() => toggle(u.id)} />)}</div>
        : <p className="empty">Personne ne correspond.</p>}
    </FullSheet>
  )
}

/** Dernière étape : l'annonce telle qu'elle sera reçue, le résumé, puis envoyer ou se l'envoyer en test */
function Preview({ text, files, n, phones, who, onClose, onSend }: {
  text: { title: string; body: string }; files: Draft[]; n: string; phones: string; who: string; onClose: () => void; onSend: (test: boolean) => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const close = () => { if (!lock.current) onClose() }
  useBackClose(true, close)
  const [now] = useState(() => new Date().toISOString())
  const { list, local } = useMemo(() => ({
    list: files.map((f): AnnFile => ({ p: f.key, n: cleanName(f.file.name), m: f.m, s: f.file.size })),
    local: new Map<string, Blob>(files.map((f) => [f.key, f.file])),
  }), [files])
  const go = async (test: boolean) => {
    if (lock.current) return
    lock.current = true; setBusy(true)
    try { await onSend(test) } finally { lock.current = false; setBusy(false) }
  }
  return (
    <div className="full-sheet" role="dialog" aria-label="Aperçu">
      <header className="topbar"><button type="button" className="icon-btn" onClick={close} aria-label="Fermer"><IconClose /></button><h1>Aperçu</h1><span className="full-sheet-side" /></header>
      <div className="full-sheet-body ann-preview">
        <p className="muted small">Voici ce que les gens vont recevoir :</p>
        <AnnouncementCard a={{ title: text.title.trim(), body: text.body.trim(), files: list, created_at: now, test: false }} local={local} />
      </div>
      <div className="ann-confirm">
        <div className="sheet-title">Envoyer à {n} ?</div>
        <div className="ann-recap">
          <span><IconPhone />{phones}</span>
          <span>{who.startsWith('cercles') ? <IconTag size={18} /> : <IconUsers size={18} />}{who[0].toUpperCase() + who.slice(1)}</span>
          {files.length > 0 && <span><IconClip size={18} /><span className="ann-names">{files.map((f) => `${f.file.name} (${fileSize(f.file.size)})`).join(', ')}</span></span>}
        </div>
        <button type="button" className="btn primary wide" disabled={busy} onClick={() => go(false)}>{busy ? <><span className="spinner" aria-hidden /> Envoi…</> : 'Envoyer maintenant'}</button>
        <button type="button" className="btn wide" disabled={busy} onClick={() => go(true)}>M'envoyer un test d'abord</button>
      </div>
    </div>
  )
}
