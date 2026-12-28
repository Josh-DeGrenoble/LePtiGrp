import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton, goBack, toolBack } from '../components/BackButton'
import { HeaderMenu } from '../components/HeaderMenu'
import { LimitedInput } from '../components/LimitedInput'
import { NoteEditor, type EditorActions } from '../components/NoteEditor'
import { ask, notify } from '../components/Dialog'
import { IconBack, IconCamera, IconMoney, IconNext, IconPencil, IconSend, IconTrash, IconCheck, IconUsers } from '../components/Icons'
import { PeopleSheet } from '../components/PeopleSheet'
import { ShareTool } from '../components/ShareTool'
import { SendTodo } from '../components/SendTodo'
import { Sheet, SheetButton } from '../components/Sheet'
import { ExpenseSheet } from './LedgerPage'
import { supabase, errMsg, type Ledger, type List, type ListItem, liveChannel, onResubscribe } from '../lib/supabase'
import { readCache, writeCache, useOnResume, useOnline } from '../lib/network'
import { cachedTools, itemStatus, useGhosts, usePeople, forgetTool } from '../lib/tools'
import { between, categoryCheck, sections } from '../lib/notes'
import { loadListPhotos, type ListPhoto } from '../lib/listPhotos'
import { PhotoSheet, PhotoThumbs } from '../components/NotePhotos'
import { todoOf } from '../lib/todo'
import { withEmoji } from '../lib/itemEmoji'
import { dbWrite, flushWrites, tempId } from '../lib/offlineDb'
import { OfflineBanner, OfflineLocked, offlineRefused } from '../components/OfflineLocked'
import { isShared } from '../lib/tools'
import { useMe } from '../lib/auth'

// Éléments en cache ou venant d'une ancienne version : valeurs par défaut des champs récents
const normalize = (its: ListItem[] | null) => (its ?? []).map((i) => ({
  ...i, list_claims: i.list_claims ?? [], qty_kind: i.qty_kind ?? 'take', level: i.level ?? null, category: i.category ?? null, position: i.position ?? i.id,
}))
const fmt = (n: number) => n.toLocaleString('fr-FR')

/**
 * Un pense-bête. Mode normal : on coche (et on dit combien on prend).
 * Mode « Modifier » : éléments, quantités, catégories et tri par glisser-déposer.
 */
export default function NoteList() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const me = useMe()
  const navState = useLocation().state as { from?: string; root?: string } | null
  const from = navState?.from
  const [list, setList] = useState<List | null>(() => {
    const full = readCache<List | null>(`list:${id}`, null)
    if (full) return full
    const c = cachedTools('notes').find((l) => l.id === id)
    return c ? { ...c, name: c.title } : null
  })
  const backTo = toolBack(from, list?.conversation_id)
  const [items, setItems] = useState<ListItem[]>(() => normalize(readCache<ListItem[]>(`items:${id}`, [])))
  // null : jamais chargées (list_photos.sql pas lancé) → aucun bouton photo
  const [photos, setPhotos] = useState<ListPhoto[] | null>(() => readCache<ListPhoto[] | null>(`list-photos:${id}`, null))
  const [photosOf, setPhotosOf] = useState<ListItem | 'list' | null>(null)
  const [missing, setMissing] = useState(false)
  const online = useOnline()
  const [params] = useSearchParams()
  const [editing, setEditing] = useState(params.has('edit'))  // ?edit=1 : bouton + du widget Android
  const [collapsed, setCollapsed] = useState<string[]>(() => readCache<string[]>(`collapsed:${id}`, []))
  const [ledger, setLedger] = useState<Ledger | null>(null)
  const claimQueue = useRef(new Map<number, Promise<void>>())
  const [linking, setLinking] = useState(false)
  const [paying, setPaying] = useState(false)
  const [reminding, setReminding] = useState(false)
  const [editingPeople, setEditingPeople] = useState(false)
  const people = usePeople(list)
  const ghosts = useGhosts(people, items.flatMap((i) => i.list_claims.map((c) => c.user_id)))
  const nameOf = new Map([...people, ...ghosts].map((p) => [p.id, p.id === me ? 'Moi' : p.display_name]))

  const loadPhotos = () => loadListPhotos(id).then((p) => { if (p) setPhotos(p) })
  useEffect(() => { if (photos) writeCache(`list-photos:${id}`, photos) }, [id, photos])
  const load = async () => {
    await flushWrites()
    loadPhotos()
    const [{ data: l, error: e1 }, { data: its, error }] = await Promise.all([
      supabase.from('lists').select('*').eq('id', id).maybeSingle(),
      supabase.from('list_items').select('*, list_claims(*)').eq('list_id', id),
    ])
    // réseau coupé en route : on garde ce qui est affiché
    if (e1 || error) return
    if (!l) { setMissing(true); return }
    setMissing(false); setList(l); writeCache(`list:${id}`, l)
    setItems(normalize(its)); writeCache(`items:${id}`, its ?? [])
    if (!its?.length) setEditing(true)  // liste vide : on commence par la remplir
  }
  useOnResume(load)
  // l'état local (modifs hors ligne comprises) reste affiché au prochain lancement sans réseau
  useEffect(() => { writeCache(`items:${id}`, items) }, [id, items])
  // Dernière modif faite ici : l'écho temps réel de mes propres coches ne recharge pas la liste en plein clic
  // (sinon une coche rapide peut revenir en arrière une fraction de seconde, puis se remettre)
  const lastLocal = useRef(0)
  useEffect(() => {
    load()
    // les autres membres voient les changements en direct ; une rafale d'événements = un seul rechargement,
    // repoussé tant que je coche (mes envois en cours sont attendus par load via flushWrites)
    let t = 0
    const soon = () => {
      clearTimeout(t)
      t = window.setTimeout(load, Math.max(300, lastLocal.current + 1200 - Date.now()))
    }
    const ch = liveChannel(`list-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'list_items', filter: `list_id=eq.${id}` }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'list_claims' }, soon)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'lists', filter: `id=eq.${id}` }, soon)
      .subscribe(onResubscribe(soon))
    // canal à part : si la table n'existe pas encore, les coches restent en direct
    const pch = liveChannel(`list-photos-${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'list_photos', filter: `list_id=eq.${id}` }, loadPhotos)
      .subscribe()
    return () => { clearTimeout(t); supabase.removeChannel(ch); supabase.removeChannel(pch) }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Toute modification s'affiche tout de suite, puis part au serveur (rechargement si refus)
  const run = async (q: PromiseLike<{ error: unknown }>) => { const { error } = await q; if (error) { notify(errMsg(error)); load() } }
  const updateItem = (item: ListItem, changes: Partial<ListItem>) => {
    lastLocal.current = Date.now()
    setItems((its) => its.map((i) => (i.id === item.id ? { ...i, ...changes } : i)))
    return run(dbWrite({ table: 'list_items', op: 'update', values: changes, match: { id: item.id } }))
  }
  const setCategories = (categories: string[]) => {
    setList((l) => l && { ...l, categories })
    return run(dbWrite({ table: 'lists', op: 'update', values: { categories }, match: { id } }))
  }
  // Dernier état affiché : une action qui attend (confirmation, serveur) ou une ligne d'ajout qui se ferme repart du bon
  const latest = useRef({ list, items })
  latest.current = { list, items }
  const secsNow = () => sections(latest.current.list, latest.current.items)
  const cats = () => secsNow().slice(1).map((s) => s.cat!)
  // Catégories renommées ou supprimées pendant l'édition : un texte encore en cours de saisie dans l'une d'elles suit
  // (sinon il recréait l'ancienne catégorie)
  const movedCats = useRef(new Map<string, string | null>())
  /** Renomme (to) ou supprime (null) une catégorie : éléments et ordre changent ensemble à l'écran, puis partent au serveur */
  const replaceCategory = async (from: string, to: string | null) => {
    lastLocal.current = Date.now()
    const categories = cats().flatMap((c) => (c !== from ? [c] : to === null ? [] : [to]))
    movedCats.current.set(from, to)
    if (to !== null) movedCats.current.delete(to)
    setItems((its) => its.map((i) => (i.category === from ? { ...i, category: to } : i)))
    setList((l) => l && { ...l, categories })
    await run(dbWrite({ table: 'list_items', op: 'update', values: { category: to }, match: { list_id: id, category: from } }))
    lastLocal.current = Date.now()
    run(dbWrite({ table: 'lists', op: 'update', values: { categories }, match: { id } }))
  }

  const act: EditorActions = {
    update: updateItem,
    add: async (content, inCat, quantity) => {
      let cat = inCat
      while (cat !== null && movedCats.current.has(cat)) cat = movedCats.current.get(cat)!
      const last = secsNow().find((s) => s.cat === cat)?.items.at(-1)
      const values = { list_id: id, content, quantity, category: cat, position: between(last) }
      const temp = tempId()
      const { data, error } = await dbWrite({ table: 'list_items', op: 'insert', values, temp })
      if (error) return notify(errMsg(error))
      // hors ligne : ligne locale (id provisoire), enregistrée au retour du réseau
      const row = (data ?? { ...values, id: temp, created_at: new Date().toISOString() }) as unknown as ListItem
      setItems((its) => (its.some((i) => i.id === row.id) ? its : [...its, ...normalize([{ ...row, list_claims: [] }])]))
    },
    remove: (item) => {
      setItems((its) => its.filter((i) => i.id !== item.id))
      run(dbWrite({ table: 'list_items', op: 'delete', match: { id: item.id } }))
    },
    addCategory: (name) => { if (!cats().includes(name)) { movedCats.current.delete(name); setCategories([...cats(), name]) } },
    renameCategory: (from, to) => {
      if (cats().includes(to)) { notify('Cette catégorie existe déjà.'); return false }
      replaceCategory(from, to)
      return true
    },
    moveCategory: (cat, dir) => {
      const l = cats(), i = l.indexOf(cat), j = i + dir
      if (i < 0 || j < 0 || j >= l.length) return
      ;[l[i], l[j]] = [l[j], l[i]]
      setCategories(l)
    },
    removeCategory: async (cat) => {
      const n = items.filter((i) => i.category === cat).length
      if (n && !(await ask(`Supprimer la catégorie « ${cat} » ? Ses ${n} élément${n > 1 ? 's' : ''} passeront dans « Sans catégorie ».`))) return
      replaceCategory(cat, null)
    },
  }

  // ---- Mode normal : cocher
  const setClaims = (item: ListItem, claims: ListItem['list_claims']) => {
    lastLocal.current = Date.now()
    setItems((its) => its.map((i) => (i.id === item.id ? { ...i, list_claims: claims } : i)))
  }
  // Je coche : je prends ce qui reste (modifiable) ; je décoche : je retire ma prise
  const toggleClaim = (item: ListItem) => {
    const mine = item.list_claims.some((c) => c.user_id === me)
    const others = item.list_claims.filter((c) => c.user_id !== me)
    const { left } = itemStatus(item.quantity, others, item.qty_kind)
    const qty = left ? left : null
    setClaims(item, mine ? others : [...others, { item_id: item.id, user_id: me, qty }])
    // clics rapides : les envois d'un même élément partent l'un après l'autre, dans l'ordre des clics,
    // et « je prends » ignore une prise déjà enregistrée (plus d'erreur list_claims_pkey)
    const prev = claimQueue.current.get(item.id) ?? Promise.resolve()
    const next = prev.then(() => run(mine
      ? dbWrite({ table: 'list_claims', op: 'delete', match: { item_id: item.id, user_id: me } })
      : dbWrite({ table: 'list_claims', op: 'upsert', values: { item_id: item.id, user_id: me, qty }, onConflict: 'item_id,user_id', ignoreDuplicates: true })))
    claimQueue.current.set(item.id, next)
  }
  // Case d'une catégorie : tout cocher, ou retirer toutes mes coches
  const toggleCategory = (its: ListItem[]) => categoryCheck(its, me).targets.forEach(toggleClaim)
  const setMyQty = (item: ListItem, raw: string) => {
    const n = parseFloat(raw.replace(',', '.'))
    const qty = n > 0 ? n : null
    if (qty === item.list_claims.find((c) => c.user_id === me)?.qty) return
    setClaims(item, item.list_claims.map((c) => (c.user_id === me ? { ...c, qty } : c)))
    run(dbWrite({ table: 'list_claims', op: 'update', values: { qty }, match: { item_id: item.id, user_id: me } }))
  }
  const toggleSection = (key: string) => {
    const next = collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key]
    setCollapsed(next); writeCache(`collapsed:${id}`, next)
  }

  const rename = async (name: string) => {
    if (!list || !name.trim() || name.trim() === list.name) return
    setList({ ...list, name: name.trim() })
    run(dbWrite({ table: 'lists', op: 'update', values: { name: name.trim() }, match: { id } }))
  }
  const destroy = async () => {
    if (!list || !(await ask(`Supprimer le pense-bête « ${list.name} » et tout son contenu ?`))) return
    const { error } = await dbWrite({ table: 'lists', op: 'delete', match: { id } })
    if (error) return notify(errMsg(error))
    forgetTool('notes', id)
    goBack(nav, backTo)
  }

  // Compte lié : « Ajouter une dépense » y ajoute une dépense (payée par moi, partagée entre les gens du compte)
  const ledgerId = list?.ledger_id ?? null
  useEffect(() => {
    if (!ledgerId) return setLedger(null)
    supabase.from('ledgers').select('*').eq('id', ledgerId).maybeSingle().then(({ data }) => setLedger(data as Ledger | null))
  }, [ledgerId])
  const ledgerPeople = usePeople(ledger)
  const linkLedger = async (lid: string | null) => {
    setLinking(false)
    const { error } = await supabase.from('lists').update({ ledger_id: lid }).eq('id', id)
    if (error) return notify(errMsg(error))
    setList((l) => (l ? { ...l, ledger_id: lid } : l))
  }

  if (!online && !list) return <Screen header={<><BackButton to={backTo} /><h1>Pense-bête</h1><span className="icon-btn" /></>}><OfflineLocked /></Screen>
  if (missing) return <Screen header={<><BackButton to={backTo} /><h1>Introuvable</h1><span className="icon-btn" /></>}>
    <p className="empty">Ce pense-bête n'existe plus ou tu n'y as plus accès.</p>
  </Screen>

  // pense-bête rien qu'à moi : pas d'étiquette « qui a coché » (c'est forcément moi) ; elles réapparaissent dès qu'il est partagé
  const solo = !list || !isShared(list)
  // un emoji au moins : la place est gardée sur toutes les lignes, les textes restent alignés
  const hasEmoji = items.some((i) => withEmoji(i.content).emoji)
  const photosFor = (item: number | null) => (photos ?? []).filter((p) => p.item_id === item)
  const row = (i: ListItem) => {
    const st = itemStatus(i.quantity, i.list_claims, i.qty_kind)
    const mine = i.list_claims.find((c) => c.user_id === me)
    const take = i.qty_kind !== 'left'
    const { emoji, text } = withEmoji(i.content)
    return (
      <div key={i.id} className={`note-item${st.done ? ' checked' : ''}`}>
        <div className="note-line"><label className="note-check">
          <input type="checkbox" checked={!!mine} onChange={() => toggleClaim(i)} />
          {hasEmoji && <span className="item-emoji" aria-hidden>{emoji}</span>}
          <span className="note-text">{text}</span>
          {take && i.quantity && <span className="qty-tag">{i.quantity}</span>}
          {!take && i.level !== null && <span className="level-tag" title="Restant"><span style={{ width: `${i.level}%` }} />{i.level} %</span>}
        </label><PhotoThumbs photos={photosFor(i.id)} compact /></div>
        {i.list_claims.length > 0 && (!solo || st.want !== null) && <div className="claims">
          {i.list_claims.map((c) => {
            // quantité chiffrée (« 4 kg ») : chacun dit combien il prend, par défaut ce qui restait ;
            // sinon (« beaucoup », rien) : juste le nom, d'autres peuvent cocher aussi
            const shown = c.qty ?? (st.want !== null ? Math.max(0, st.want - i.list_claims.filter((o) => o.user_id !== c.user_id).reduce((n, o) => n + Number(o.qty ?? 0), 0)) : null)
            return c.user_id === me && take && st.want !== null
              ? <label key={c.user_id} className="claim mine">{solo ? '×' : 'Moi ×'}
                  <input inputMode="decimal" placeholder="?" defaultValue={shown ?? ''} key={shown ?? ''} aria-label="Combien j'en prends"
                    onBlur={(e) => setMyQty(i, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
              : solo ? null : <span key={c.user_id} className={`claim${c.user_id === me ? ' mine' : ''}`}>{nameOf.get(c.user_id) ?? '?'}{shown !== null && take && st.want !== null && ` × ${fmt(Number(shown))}`}</span>
          })}
          {st.want !== null && <span className={`claim-status${st.done ? ' ok' : ''}`}>
            {st.done ? `${fmt(st.got || st.want)}/${fmt(st.want)} ✓` : `reste ${fmt(st.left!)}`}
          </span>}
        </div>}
      </div>
    )
  }
  // partagé et sans réseau : lecture seule, sauf cocher / dire combien je prends (mes lignes à moi, envoyées au retour du réseau)
  const ro = !online && !!list && isShared(list)
  // rappel de ce que personne n'a pris : dans la conv liée, sinon en privé aux autres participants
  const todo = list && !solo ? todoOf(list, items) : null
  const secs = sections(list, items).filter((s) => s.items.length)
  const hasCats = secs.some((s) => s.cat !== null)

  return (
    <Screen header={<>
      <BackButton to={backTo} />
      <div className="chat-title">
        {editing && !ro
          ? <LimitedInput max={40} className="title-input" defaultValue={list?.name} key={list?.name} aria-label="Nom du pense-bête"
              onBlur={(e) => rename(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          : <span className="title-edit"><span>{list?.name ?? '…'}</span></span>}
      </div>
      <HeaderMenu convId={list?.conversation_id ?? undefined} />
      <button className={`icon-btn edit-icon${editing && !ro ? ' on' : ''}${ro ? ' ro-dim' : ''}`} aria-label={editing && !ro ? 'Terminer' : 'Modifier'}
        onClick={() => ro ? offlineRefused() : setEditing(!editing)}><IconPencil size={20} /></button>
    </>}>
      {list && (ledger
        ? <div className="ledger-link fade-in">
            <button className="ledger-link-name" onClick={() => nav(`/accounts/${ledger.id}`, { state: { from: `/notes/${id}`, root: navState?.root } })}>
              <IconMoney size={18} /><span>{ledger.name}</span><IconNext size={14} />
            </button>
            {editing
              ? <button className="btn small" onClick={() => setLinking(true)}>Changer</button>
              : <button className="btn primary small" disabled={!ledgerPeople.length || ro} onClick={() => setPaying(true)}>Ajouter une dépense</button>}
          </div>
        : editing && <button className="ledger-link add" onClick={() => setLinking(true)}>
            <IconMoney size={18} /> Lier à un compte <small>pour noter ce que tu as payé</small>
          </button>)}
      {linking && <LedgerPicker current={ledgerId} conv={list?.conversation_id ?? null} onPick={linkLedger} onClose={() => setLinking(false)} />}
      {paying && ledger && <ExpenseSheet expense={null} ledgerId={ledger.id} me={me} defaultLabel={list?.name ?? ''}
        people={ledgerPeople.map((p) => ({ id: p.id, name: p.id === me ? 'Moi' : p.display_name }))}
        onClose={() => setPaying(false)} onSaved={(e) => notify(`${e.label} ajouté au compte « ${ledger.name} »`)} />}
      {ro && <OfflineBanner />}
      {editing && !ro ? <>
        {/* seul : « Partager » (conv ou amis) ; avec des amis : modifier les participants ; dans une conv : ce sont ses membres */}
        <div className="note-people">
          <ShareTool kind="notes" item={list} me={me} onShared={(patch) => setList((l) => l && { ...l, ...patch })} />
          {list && !list.conversation_id && list.participants.some((p) => p !== me) && <button className="settings-row share-tool"
            onClick={() => online ? setEditingPeople(true) : notify('Pas de réseau : il faut être connecté pour modifier les participants.')}>
            <IconUsers size={20} />
            <span><b>Modifier les participants</b><small className="muted">{list.participants.map((p) => nameOf.get(p)).filter(Boolean).join(', ')}</small></span>
          </button>}
        </div>
        {photos && <button className="settings-row share-tool note-photos-row" onClick={() => setPhotosOf('list')}>
          <IconCamera size={20} />
          <span><b>Photos du pense-bête</b><small className="muted">{photosFor(null).length || 'Aucune'}</small></span>
        </button>}
        <NoteEditor list={list} items={items} act={act}
          photoCount={photos ? (i) => photosFor(i.id).length : undefined}
          onPhotos={(i) => i.id < 0 ? notify('Cet élément attend le réseau pour être enregistré : tu pourras ensuite y mettre des photos.') : setPhotosOf(i)} />
        {editingPeople && list && <PeopleSheet participants={list.participants} people={people} me={me}
          hint="Ce qu'une personne retirée avait coché redevient à prendre."
          leaveAsk={`Quitter le pense-bête « ${list.name} » ? Tu n'y auras plus accès, et ce que tu as coché redevient à prendre.`}
          leftText="Tu as quitté le pense-bête"
          save={(add, remove) => supabase.rpc('edit_list_participants', { list: list.id, add, remove })}
          onClose={() => setEditingPeople(false)}
          onLeft={() => { forgetTool('notes', id); goBack(nav, backTo) }}
          onSaved={(participants) => {
            setList((l) => { const n = l && { ...l, participants }; if (n) writeCache(`list:${id}`, n); return n })
            writeCache('tools:notes', cachedTools('notes').map((t) => t.id === id ? { ...t, participants } : t))
            load()
          }} />}
        {list && <button className="settings-row danger note-delete" onClick={destroy}><IconTrash /><span>Supprimer le pense-bête</span></button>}
      </> : <>
        {todo && <button className={`ledger-link add${ro ? ' ro-dim' : ''}`} onClick={() => ro ? offlineRefused() : setReminding(true)}>
          <IconSend size={18} /> Rappeler ce qui reste à prendre
        </button>}
        {reminding && list && todo && <SendTodo list={list} todo={todo} people={people} me={me} onClose={() => setReminding(false)} />}
        <PhotoThumbs photos={photosFor(null)} />
        {items.length === 0 && <p className="empty">Rien pour l'instant. Touche « Modifier » pour ajouter des éléments.</p>}
        {secs.map((s) => {
          const key = s.cat ?? ''
          const done = s.items.filter((i) => itemStatus(i.quantity, i.list_claims, i.qty_kind).done)
          const open = !collapsed.includes(key)
          // dans chaque catégorie, ce qui est déjà pris passe en bas
          const ordered = [...s.items.filter((i) => !done.includes(i)), ...done]
          return <div key={key} className="note-section">
            {hasCats && <div className="note-cat-line">
              <CategoryBox name={s.cat ?? 'Sans catégorie'} items={s.items} me={me} onToggle={() => toggleCategory(s.items)} />
              <button className={`note-cat${open ? ' open' : ''}`} onClick={() => toggleSection(key)}>
                <span>{s.cat ?? 'Sans catégorie'}</span><small>{done.length}/{s.items.length}</small><IconBack size={16} />
              </button>
            </div>}
            <div className={`fold${open ? '' : ' out'}`}><div className="fold-in note-items">{ordered.map(row)}</div></div>
          </div>
        })}
      </>}
      {photosOf && list && <PhotoSheet listId={list.id} item={photosOf === 'list' ? null : photosOf}
        photos={photosFor(photosOf === 'list' ? null : photosOf.id)} onClose={() => setPhotosOf(null)}
        onAdded={(p) => setPhotos((l) => [...(l ?? []).filter((x) => x.id !== p.id), p])}
        onRemoved={(pid) => setPhotos((l) => (l ?? []).filter((x) => x.id !== pid))} />}
    </Screen>
  )
}

/** Case « toute la catégorie » : pleine si tout est pris, tiret si une partie ; inactive si tout est pris par d'autres */
function CategoryBox({ name, items, me, onToggle }: { name: string; items: ListItem[]; me: string; onToggle: () => void }) {
  const { checked, some, targets } = categoryCheck(items, me)
  return <label className="cat-check">
    <input type="checkbox" checked={checked} disabled={!targets.length} onChange={onToggle}
      ref={(el) => { if (el) el.indeterminate = some }} aria-label={`${checked ? 'Décocher' : 'Cocher'} toute la catégorie ${name}`} />
  </label>
}

/** Choix du compte à lier : ceux de la même conv d'abord */
function LedgerPicker({ current, conv, onPick, onClose }: { current: string | null; conv: string | null; onPick: (id: string | null) => void; onClose: () => void }) {
  const nav = useNavigate()
  const [ledgers, setLedgers] = useState<Ledger[] | null>(null)
  useEffect(() => {
    supabase.from('ledgers').select('*').order('created_at', { ascending: false })
      .then(({ data }) => setLedgers(((data ?? []) as Ledger[]).sort((a, b) => Number(b.conversation_id === conv) - Number(a.conversation_id === conv))))
  }, [conv])
  return (
    <Sheet open onClose={onClose} title="Lier à un compte">
      {ledgers?.length === 0 && <p className="muted small center">Aucun compte pour l'instant.</p>}
      <div className="list-card">
        {ledgers?.map((l) => (
          <button key={l.id} className="settings-row" onClick={() => onPick(l.id)}>
            <IconMoney size={20} /><span>{l.name}</span>{l.id === current && <IconCheck />}
          </button>
        ))}
      </div>
      <SheetButton onClick={() => nav('/accounts/new')}>Créer un compte</SheetButton>
      {current && <SheetButton danger onClick={() => onPick(null)}>Délier le compte</SheetButton>}
    </Sheet>
  )
}
