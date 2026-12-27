import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { LimitedInput } from './LimitedInput'
import { IconCamera, IconClose, IconDown, IconPlus, IconTrash } from './Icons'
import { between, sections } from '../lib/notes'
import { autoEmoji } from '../lib/itemEmoji'
import type { List, ListItem } from '../lib/supabase'

type Row = { key: string; cat: string | null; item?: ListItem }
type Drag = { id: number; rows: Row[] }

export type EditorActions = {
  update: (item: ListItem, changes: Partial<ListItem>) => void
  add: (content: string, cat: string | null, quantity: string | null) => void
  remove: (item: ListItem) => void
  addCategory: (name: string) => void
  /** false : nom refusé, le champ reprend l'ancien */
  renameCategory: (from: string, to: string) => boolean
  removeCategory: (cat: string) => void
  moveCategory: (cat: string, dir: -1 | 1) => void
}

/** Mode édition d'un pense-bête : éléments et catégories, tri par glisser-déposer avec la poignée ⠿ */
export function NoteEditor({ list, items, act, photoCount, onPhotos }: {
  list: List | null; items: ListItem[]; act: EditorActions
  /** absent : photos pas disponibles, pas de bouton */
  photoCount?: (item: ListItem) => number; onPhotos: (item: ListItem) => void
}) {
  const flat = (): Row[] => sections(list, items).flatMap((s) => [
    { key: `c:${s.cat ?? ''}`, cat: s.cat },
    ...s.items.map((i) => ({ key: `i:${i.id}`, cat: s.cat, item: i })),
  ])
  const [drag, setDrag] = useState<Drag | null>(null)
  const live = useRef<Drag | null>(null)  // même valeur, à jour tout de suite (plusieurs gestes entre deux affichages)
  const show = (d: Drag | null) => { live.current = d; setDrag(d) }
  const els = useRef(new Map<string, HTMLElement>())
  const root = useRef<HTMLDivElement>(null)
  const pointer = useRef({ id: 0, y: 0 })
  const rows = drag?.rows ?? flat()
  const catList = rows.filter((r) => !r.item && r.cat !== null).map((r) => r.cat!)

  // ---- Glisser-déposer (doigt ou souris) : l'élément change de place dès qu'on dépasse le milieu d'un voisin
  const start = (e: React.PointerEvent, item: ListItem) => {
    if (live.current || e.button !== 0) return
    e.preventDefault()
    show({ id: item.id, rows: flat() })
    pointer.current = { id: e.pointerId, y: e.clientY }
  }
  const place = () => {
    const d = live.current
    if (!d) return
    const y = pointer.current.y
    const at = d.rows.findIndex((r) => r.item?.id === d.id)
    const mid = (k: number) => { const b = els.current.get(d.rows[k].key)!.getBoundingClientRect(); return b.top + b.height / 2 }
    let to = at
    while (to + 1 < d.rows.length && y > mid(to + 1)) to++
    while (to - 1 > 0 && y < mid(to - 1)) to--  // jamais au-dessus du premier en-tête
    if (to === at) return
    const next = [...d.rows]
    const [row] = next.splice(at, 1)
    next.splice(to, 0, row)
    // affiché tout de suite : la mesure suivante part de la nouvelle disposition
    flushSync(() => show({ ...d, rows: next }))
  }
  const drop = () => {
    const d = live.current
    if (!d) return
    const at = d.rows.findIndex((r) => r.item?.id === d.id)
    let h = at
    while (d.rows[h].item) h--  // en-tête de catégorie au-dessus
    const cat = d.rows[h].cat
    const item = d.rows[at].item!
    show(null)
    const before = flat().findIndex((r) => r.item?.id === d.id)
    if (at === before) return  // reposé à sa place
    act.update(item, { category: cat, position: between(d.rows[at - 1]?.item, d.rows[at + 1]?.item) })
  }
  const handlers = useRef({ place, drop })
  handlers.current = { place, drop }
  // Écoutés sur toute la page : l'élément change de place dans la page en cours de geste, et le doigt peut finir
  // hors de la liste (en-tête, bas de page). Sinon le relâchement était perdu et l'élément restait « en main ».
  const dragging = !!drag
  useEffect(() => {
    if (!dragging) return
    const mine = (e: PointerEvent) => e.pointerId === pointer.current.id
    const onMove = (e: PointerEvent) => { if (mine(e)) { pointer.current.y = e.clientY; handlers.current.place() } }
    const onUp = (e: PointerEvent) => { if (mine(e)) handlers.current.drop() }
    const onCancel = (e: PointerEvent) => { if (mine(e)) show(null) }  // geste interrompu : rien ne bouge
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    // défilement automatique près des bords, même doigt immobile
    const scroller = root.current?.closest('.content')
    const timer = window.setInterval(() => {
      if (!scroller) return
      const r = scroller.getBoundingClientRect(), y = pointer.current.y, top = scroller.scrollTop
      if (y < r.top + 50) scroller.scrollBy(0, -8)
      else if (y > r.bottom - 50) scroller.scrollBy(0, 8)
      if (scroller.scrollTop !== top) handlers.current.place()
    }, 16)
    return () => {
      clearInterval(timer)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [dragging])

  const hasEmoji = items.some((i) => autoEmoji(i.content))
  let cat: string | null = null  // catégorie de la ligne affichée = dernier en-tête au-dessus (l'élément glissé en change en route)
  return (
    <div ref={root} className={`note-editor${drag ? ' sorting' : ''}`}>
      {/* Liste à plat : la ligne d'ajout garde la même clé (add:<catégorie>) et le même parent, elle n'est jamais
          démontée quand un élément s'ajoute au-dessus → son champ garde le focus et le clavier reste ouvert */}
      {rows.flatMap((r, idx) => {
        if (!r.item) cat = r.cat
        const add = (idx + 1 >= rows.length || !rows[idx + 1].item) && <AddItem key={`add:${cat ?? ''}`} cat={cat} onAdd={act.add} />
        const ref = (el: HTMLElement | null) => { if (el) els.current.set(r.key, el); else els.current.delete(r.key) }
        if (!r.item) {
          return [<div key={r.key} ref={ref} className={`edit-cat${r.cat === null ? ' none' : ''}`}>
            {r.cat === null ? <span>Sans catégorie</span> : <>
              <NameInput key={r.cat} value={r.cat} label="Nom de la catégorie" onSave={(v) => act.renameCategory(r.cat!, v)} />
              <button className="icon-btn cat-move up" disabled={r.cat === catList[0]} onClick={() => act.moveCategory(r.cat!, -1)} aria-label="Monter la catégorie"><IconDown size={18} /></button>
              <button className="icon-btn cat-move" disabled={r.cat === catList.at(-1)} onClick={() => act.moveCategory(r.cat!, 1)} aria-label="Descendre la catégorie"><IconDown size={18} /></button>
              <button className="icon-btn" onClick={() => act.removeCategory(r.cat!)} aria-label="Supprimer la catégorie"><IconTrash size={18} /></button>
            </>}
          </div>, add]
        }
        const i = r.item
        return [
          <div key={r.key} ref={ref} className={`edit-item${drag?.id === i.id ? ' dragging' : ''}`}>
            <span className="drag-handle" onPointerDown={(e) => start(e, i)} aria-label="Déplacer">⠿</span>
            {hasEmoji && <span className="item-emoji" aria-hidden>{autoEmoji(i.content)}</span>}
            <NameInput key={i.content} value={i.content} label="Élément" onSave={(v) => { act.update(i, { content: v }) }} />
            <input className="qty-input" maxLength={8} placeholder="Qté" defaultValue={i.qty_kind === 'left' ? '' : i.quantity ?? ''} key={`q${i.quantity}`} aria-label="Quantité"
              onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== i.quantity || i.qty_kind === 'left') act.update(i, { quantity: v, qty_kind: 'take', level: null }) }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
            {photoCount && <button className={`icon-btn edit-photo${photoCount(i) ? ' has' : ''}`} onClick={() => onPhotos(i)} aria-label={`Photos (${photoCount(i)})`}>
              <IconCamera size={20} />{photoCount(i) > 0 && <small>{photoCount(i)}</small>}
            </button>}
            <button className="icon-btn" onClick={() => act.remove(i)} aria-label="Supprimer"><IconClose /></button>
          </div>,
          add,
        ]
      })}
      <NewCategory onAdd={act.addCategory} />
    </div>
  )
}

/** Nom modifiable, enregistré en quittant le champ ; vidé ou refusé, il reprend l'ancien */
function NameInput({ value, label, onSave }: { value: string; label: string; onSave: (v: string) => boolean | void }) {
  const [reset, setReset] = useState(0)
  return <LimitedInput max={30} defaultValue={value} key={reset} aria-label={label}
    onBlur={(e) => {
      const v = e.target.value.trim()
      if (v === value) return
      if (!v || onSave(v) === false) setReset((n) => n + 1)
    }}
    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
}

/**
 * Ajout d'un élément, avec sa quantité déjà là : on tape le nom, on touche « Qté » (le clavier reste ouvert),
 * Entrée ajoute et ramène sur le nom pour le suivant.
 * Dès qu'on écrit, la ligne suivante apparaît : la toucher ajoute l'élément en cours et place le curseur dessus,
 * sans que le focus quitte le champ (le clavier ne se ferme pas).
 */
function AddItem({ cat, onAdd }: { cat: string | null; onAdd: (c: string, cat: string | null, q: string | null) => void }) {
  const [v, setV] = useState('')
  const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)
  // Texte tapé mais pas encore validé : enregistré quand la ligne disparaît (OK, retour, fermeture de l'appli)
  const pending = useRef({ v, q, onAdd })
  pending.current = { v, q, onAdd }
  useEffect(() => {
    const flush = () => {
      const { v, q, onAdd } = pending.current
      if (!v.trim()) return
      pending.current.v = ''
      onAdd(v.trim(), cat, q.trim() || null); setV(''); setQ('')
    }
    window.addEventListener('pagehide', flush)
    return () => { window.removeEventListener('pagehide', flush); flush() }
  }, [cat])
  const commit = () => {
    if (!v.trim()) return input.current?.focus()
    onAdd(v.trim(), cat, q.trim() || null); setV(''); setQ('')
    input.current?.focus()
  }
  const emoji = autoEmoji(v)
  const submit = (e: React.FormEvent) => { e.preventDefault(); commit() }
  return <div>
    <form className="edit-add" onSubmit={submit}>
      {emoji ? <span className="item-emoji" aria-hidden>{emoji}</span> : <IconPlus size={18} />}
      <LimitedInput ref={input} max={30} enterKeyHint="next" placeholder={cat ? `Ajouter dans ${cat}…` : 'Ajouter un élément…'} value={v} onChange={(e) => setV(e.target.value)} />
      <input className="qty-input" maxLength={8} enterKeyHint="next" placeholder="Qté" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Quantité"
        onKeyDown={(e) => { if (e.key === 'Enter') submit(e) }} />
      <button type="submit" hidden />
    </form>
    {v.trim() && <div className="edit-add next" role="button" aria-label="Élément suivant"
      onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => { e.preventDefault(); commit() }}>
      <IconPlus size={18} /><span>Élément suivant…</span>
    </div>}
  </div>
}

function NewCategory({ onAdd }: { onAdd: (name: string) => void }) {
  const [v, setV] = useState('')
  const pending = useRef({ v, onAdd })
  pending.current = { v, onAdd }
  useEffect(() => () => { const { v, onAdd } = pending.current; if (v.trim()) onAdd(v.trim()) }, [])
  return (
    <form className="edit-newcat" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV('') } }}>
      <LimitedInput max={30} placeholder="Nouvelle catégorie (ex. Bouffe)" value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn" disabled={!v.trim()}>Créer</button>
    </form>
  )
}
