import { useEffect, useRef, useState } from 'react'
import { orientedPhoto, HD_MAX } from '../lib/media'
import { IconClose, IconSend } from './Icons'
import { SnapToggle, HdToggle } from './SnapToggle'
import { useBackClose } from '../lib/backClose'

type Pt = { x: number; y: number }
type Stroke = { color: string; width: number; pts: Pt[] }
/** Texte posé sur la photo : centre (x, y), taille relative (scale), angle (rot, radians), style. */
type Txt = { id: number; text: string; x: number; y: number; color: string; scale: number; rot: number; box: boolean }
type Snapshot = { strokes: Stroke[]; texts: Txt[] }
/** Saisie en cours : nouveau texte (id null) ou modification d'un texte existant. */
type Draft = { id: number | null; text: string; color: string; scale: number; box: boolean }
type Gesture =
  | { kind: 'drag'; id: number; dx: number; dy: number; sx: number; sy: number; at: number; moved: boolean; before: Txt[] }
  | { kind: 'pinch'; id: number; d0: number; a0: number; c0: Pt; t0: Txt; before: Txt[] }

const COLORS = ['#ffffff', '#111111', '#ef4444', '#f59e0b', '#22c55e', '#2563eb', '#a855f7']
const MIN_SCALE = 0.35, MAX_SCALE = 4
const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s))
// curseur 0..100 ↔ taille, en échelle logarithmique (plus fin pour les petites tailles)
const toSlider = (s: number) => Math.round((Math.log(s / MIN_SCALE) / Math.log(MAX_SCALE / MIN_SCALE)) * 100)
const fromSlider = (v: number) => MIN_SCALE * Math.pow(MAX_SCALE / MIN_SCALE, v / 100)
const ink = (c: string) => (c === '#ffffff' || c === '#f59e0b' ? '#111111' : '#ffffff')
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y)
const angle = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x)

/**
 * Retouche avant envoi, façon Snapchat : dessin au doigt, textes multi-lignes
 * (déplacer, pincer pour agrandir/tourner, toucher pour modifier, glisser sur la corbeille), légende.
 * Le retour du téléphone quitte d'abord l'action en cours (saisie, dessin), puis l'éditeur.
 * Le rendu se fait directement à la taille d'envoi (1600 px max).
 */
export function PhotoEditor({ file, onCancel, onSend }: {
  file: Blob; onCancel: () => void; onSend: (canvas: HTMLCanvasElement, caption: string, snap: boolean, hd: boolean) => Promise<void>
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const trash = useRef<HTMLDivElement>(null)
  const [img, setImg] = useState<HTMLCanvasElement | null>(null)
  const [quarter, setQuarter] = useState(0)
  const [err, setErr] = useState('')
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [texts, setTexts] = useState<Txt[]>([])
  const [history, setHistory] = useState<Snapshot[]>([])
  const [mode, setMode] = useState<'move' | 'draw'>('move')
  const [color, setColor] = useState(COLORS[2])
  const [brush, setBrush] = useState(1)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [dragging, setDragging] = useState<'no' | 'yes' | 'over'>('no')
  const [caption, setCaption] = useState('')
  const [busy, setBusy] = useState(false)
  const [snap, setSnap] = useState(false)
  const live = useRef<Stroke | null>(null)
  const pointers = useRef(new Map<number, Pt>())
  const gesture = useRef<Gesture | null>(null)
  const selected = useRef<number | null>(null)
  const idSeq = useRef(0)


  // « Qualité d'origine » : photo rechargée en pleine définition, retouches remises à l'échelle
  const [hd, setHd] = useState(false)
  const loaded = useRef<HTMLCanvasElement | null>(null)
  // photo redressée (EXIF) puis pivotée à la demande : pivoter efface les retouches
  useEffect(() => {
    orientedPhoto(file, quarter, hd ? HD_MAX : undefined).then((next) => {
      const prev = loaded.current
      const k = prev ? next.width / prev.width : 1
      if (k !== 1) {
        const sc = (ss: Stroke[]) => ss.map((st) => ({ ...st, width: st.width * k, pts: st.pts.map((p) => ({ x: p.x * k, y: p.y * k })) }))
        const tc = (ts: Txt[]) => ts.map((t) => ({ ...t, x: t.x * k, y: t.y * k }))
        setStrokes(sc); setTexts(tc)
        setHistory((h) => h.map((x) => ({ ...x, strokes: sc(x.strokes), texts: tc(x.texts) })))
      }
      loaded.current = next
      setImg(next)
    }, () => setErr('Impossible de lire cette image.'))
  }, [file, quarter, hd])
  const rotate = () => { setStrokes([]); setTexts([]); setHistory([]); loaded.current = null; setQuarter((q) => q + 1) }

  // rapport écran / photo (pour l'aperçu de la saisie et du pinceau à la bonne taille)
  const [shown, setShown] = useState(0.25)
  useEffect(() => {
    const c = canvas.current
    if (!c || !img) return
    const ro = new ResizeObserver(() => setShown(c.getBoundingClientRect().width / img.width || 0.25))
    ro.observe(c)
    return () => ro.disconnect()
  }, [img])
  const size = img ? { w: img.width, h: img.height } : { w: 1, h: 1 }
  const fontPx = Math.round(Math.min(size.w, size.h * 1.2) * 0.075)
  const brushPx = (b: number) => Math.max(3, (size.w / 120) * b)
  const remember = (t = texts, s = strokes) => setHistory((h) => [...h.slice(-40), { strokes: s, texts: t }])

  // ---- rendu ----
  const font = (t: { scale: number }) => `700 ${Math.round(fontPx * t.scale)}px system-ui, sans-serif`
  const measure = (g: CanvasRenderingContext2D, t: Txt) => {
    g.font = font(t)
    const fs = fontPx * t.scale, lines = t.text.split('\n')
    const w = Math.max(...lines.map((l) => g.measureText(l).width), fs * 0.3)
    const pad = t.box ? fs * 0.35 : 0
    return { lines, fs, lh: fs * 1.2, w: w + pad * 2, h: lines.length * fs * 1.2 + pad * 2 }
  }
  const drawText = (g: CanvasRenderingContext2D, t: Txt) => {
    const m = measure(g, t)
    g.save()
    g.translate(t.x, t.y); g.rotate(t.rot)
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'
    if (t.box) {
      g.fillStyle = t.color
      g.beginPath(); g.roundRect(-m.w / 2, -m.h / 2, m.w, m.h, m.fs * 0.3); g.fill()
    }
    m.lines.forEach((l, i) => {
      const y = -((m.lines.length - 1) * m.lh) / 2 + i * m.lh
      if (t.box) { g.fillStyle = ink(t.color); g.fillText(l, 0, y); return }
      g.lineWidth = m.fs / 7; g.strokeStyle = t.color === '#111111' ? '#ffffff' : '#000000'
      g.strokeText(l, 0, y)
      g.fillStyle = t.color; g.fillText(l, 0, y)
    })
    g.restore()
  }
  const render = () => {
    const c = canvas.current
    if (!c || !img) return
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0, c.width, c.height)
    g.lineCap = 'round'; g.lineJoin = 'round'
    for (const s of [...strokes, ...(live.current ? [live.current] : [])]) {
      g.strokeStyle = s.color; g.lineWidth = s.width
      g.beginPath()
      s.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)))
      if (s.pts.length === 1) g.lineTo(s.pts[0].x + 0.1, s.pts[0].y)
      g.stroke()
    }
    // le texte en cours de modification est masqué (il s'affiche dans la zone de saisie)
    for (const t of texts) if (t.id !== draft?.id) drawText(g, t)
  }
  useEffect(render)

  // ---- gestes ----
  const toCanvas = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvas.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * size.w, y: ((e.clientY - r.top) / r.height) * size.h }
  }
  const cssToCanvas = () => size.w / (canvas.current?.getBoundingClientRect().width || size.w)
  const hitText = (p: Pt) => {
    const g = canvas.current!.getContext('2d')!
    const margin = 24 * cssToCanvas()
    return [...texts].reverse().find((t) => {
      const m = measure(g, t)
      const dx = p.x - t.x, dy = p.y - t.y
      const lx = dx * Math.cos(-t.rot) - dy * Math.sin(-t.rot), ly = dx * Math.sin(-t.rot) + dy * Math.cos(-t.rot)
      return Math.abs(lx) < m.w / 2 + margin && Math.abs(ly) < m.h / 2 + margin
    })
  }
  const overTrash = (e: { clientX: number; clientY: number }) => {
    const r = trash.current?.getBoundingClientRect()
    return !!r && e.clientX > r.left - 20 && e.clientX < r.right + 20 && e.clientY > r.top - 20 && e.clientY < r.bottom + 20
  }
  const startPinch = () => {
    const [a, b] = [...pointers.current.values()]
    const id = gesture.current?.id ?? selected.current ?? hitText({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })?.id
    const t0 = texts.find((t) => t.id === id)
    const before = gesture.current?.before ?? texts
    gesture.current = t0 ? { kind: 'pinch', id: t0.id, d0: dist(a, b), a0: angle(a, b), c0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, t0, before } : null
    setDragging('no')
  }

  const down = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId)
    const p = toCanvas(e)
    pointers.current.set(e.pointerId, p)
    if (mode === 'draw') {
      // 2e doigt pendant un trait : on l'abandonne (souvent un appui involontaire)
      if (pointers.current.size > 1) { live.current = null; render(); return }
      live.current = { color, width: brushPx(brush), pts: [p] }; render(); return
    }
    if (pointers.current.size === 2) { startPinch(); return }
    if (pointers.current.size > 2) return
    const t = hitText(p)
    if (!t) { gesture.current = null; return }
    selected.current = t.id
    // le texte touché passe au premier plan
    setTexts((ts) => [...ts.filter((x) => x.id !== t.id), t])
    gesture.current = { kind: 'drag', id: t.id, dx: p.x - t.x, dy: p.y - t.y, sx: e.clientX, sy: e.clientY, at: Date.now(), moved: false, before: texts }
  }
  const move = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    const p = toCanvas(e)
    pointers.current.set(e.pointerId, p)
    if (live.current) { live.current.pts.push(p); render(); return }
    const g = gesture.current
    if (!g) return
    if (g.kind === 'drag') {
      if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 8) return
      g.moved = true
      setDragging(overTrash(e) ? 'over' : 'yes')
      setTexts((ts) => ts.map((t) => (t.id === g.id ? { ...t, x: p.x - g.dx, y: p.y - g.dy } : t)))
      return
    }
    const [a, b] = [...pointers.current.values()]
    if (!b) return
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
    let rot = g.t0.rot + angle(a, b) - g.a0
    // aimant à l'horizontale (± 4°)
    const k = Math.round(rot / (Math.PI / 2)) * (Math.PI / 2)
    if (Math.abs(rot - k) < 0.07 && k === 0) rot = 0
    const next = { ...g.t0, scale: clampScale(g.t0.scale * (dist(a, b) / g.d0)), rot, x: g.t0.x + c.x - g.c0.x, y: g.t0.y + c.y - g.c0.y }
    setTexts((ts) => ts.map((t) => (t.id === g.id ? next : t)))
  }
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    if (live.current) {
      const s = live.current; live.current = null
      remember(); setStrokes((x) => [...x, s])
      return
    }
    const g = gesture.current
    if (!g) return
    if (g.kind === 'pinch') {
      // il reste un doigt : on repart en déplacement simple depuis là, sans saut
      if (pointers.current.size === 1) {
        const [p] = [...pointers.current.values()]
        const t = texts.find((x) => x.id === g.id)
        gesture.current = t ? { kind: 'drag', id: t.id, dx: p.x - t.x, dy: p.y - t.y, sx: 0, sy: 0, at: 0, moved: true, before: g.before } : null
      } else if (pointers.current.size === 0) { setHistory((h) => [...h.slice(-40), { strokes, texts: g.before }]); gesture.current = null }
      return
    }
    if (pointers.current.size) return
    gesture.current = null
    setDragging('no')
    if (!g.moved) {
      // simple toucher : modifier le texte
      if (Date.now() - g.at < 400) { const t = texts.find((x) => x.id === g.id); if (t) openDraft(t) }
      return
    }
    if (overTrash(e)) { setTexts((ts) => ts.filter((t) => t.id !== g.id)); selected.current = null }
    setHistory((h) => [...h.slice(-40), { strokes, texts: g.before }])
  }

  // ---- saisie ----
  const openDraft = (t?: Txt) => {
    if (t) { setColor(t.color); setDraft({ id: t.id, text: t.text, color: t.color, scale: t.scale, box: t.box }) }
    else setDraft({ id: null, text: '', color, scale: 1, box: false })
    setMode('move')
  }
  const commitDraft = () => {
    const d = draft
    setDraft(null)
    if (!d) return
    const v = d.text.replace(/\s+$/, '').replace(/^\s*\n/, '')
    if (d.id === null) {
      if (!v.trim()) return
      const id = ++idSeq.current
      selected.current = id
      remember()
      setTexts((ts) => [...ts, { id, text: v, x: size.w / 2, y: size.h / 2, color: d.color, scale: d.scale, rot: 0, box: d.box }])
      return
    }
    remember()
    if (!v.trim()) { setTexts((ts) => ts.filter((t) => t.id !== d.id)); return }
    setTexts((ts) => ts.map((t) => (t.id === d.id ? { ...t, text: v, color: d.color, scale: d.scale, box: d.box } : t)))
  }
  const cancelDraft = () => setDraft(null)
  // Retour du téléphone : la pop-up la plus récente se ferme d'abord.
  // Éditeur ouvert → dessin → saisie : le retour termine la saisie (texte gardé), puis le dessin, puis ferme.
  useBackClose(true, onCancel)
  useBackClose(mode === 'draw', () => setMode('move'))
  useBackClose(draft !== null, commitDraft)
  const pickColor = (c: string) => { setColor(c); if (draft) setDraft({ ...draft, color: c }) }

  const undo = () => {
    const last = history.at(-1)
    if (!last) return
    setStrokes(last.strokes); setTexts(last.texts)
    setHistory((h) => h.slice(0, -1))
  }
  const sendLock = useRef(false)  // anti double appui (busy n'est à jour qu'au rendu suivant)
  const send = async () => {
    if (!canvas.current || sendLock.current) return
    sendLock.current = true
    setBusy(true); setErr('')
    try { await onSend(canvas.current, caption.trim(), snap, hd) } catch (e) { setErr((e as Error).message ?? String(e)); setBusy(false); sendLock.current = false }
  }

  // aperçu de la saisie à la taille réelle du texte sur la photo
  const draftPx = Math.max(14, Math.round(fontPx * (draft?.scale ?? 1) * shown))

  return (
    <div className="photo-editor">
      <div className="pe-top" style={draft ? { visibility: 'hidden' } : undefined}>
        <button className="pe-btn" onClick={onCancel} aria-label="Annuler"><IconClose size={22} /></button>
        <span className="pe-spacer" />
        <button className="pe-btn" onClick={rotate} disabled={!img} aria-label="Pivoter la photo">⟳</button>
        <button className="pe-btn" onClick={undo} disabled={!history.length} aria-label="Annuler la dernière retouche">↶</button>
        <button className={`pe-btn${mode === 'draw' ? ' on' : ''}`} onClick={() => setMode(mode === 'draw' ? 'move' : 'draw')} aria-label="Dessiner">✏️</button>
        <button className="pe-btn" onClick={() => openDraft()} disabled={!img} aria-label="Ajouter du texte">Aa</button>
      </div>
      {mode === 'draw' && <Colors color={color} onPick={pickColor} />}
      <div className="pe-stage">
        {err && !img ? <p className="pe-error">{err}</p> : img
          ? <canvas ref={canvas} width={size.w} height={size.h} className={mode === 'draw' ? 'drawing' : ''}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
          : <span className="spinner" />}
        {mode === 'draw' && <SizeSlider value={toSlider(brush)} onChange={(v) => setBrush(fromSlider(v))} label="Épaisseur du trait"
          preview={<span className="pe-dot" style={{ width: Math.max(6, brushPx(brush) * shown), height: Math.max(6, brushPx(brush) * shown), background: color }} />} />}
        {dragging !== 'no' && <div ref={trash} className={`pe-trash${dragging === 'over' ? ' over' : ''}`} aria-hidden>🗑️</div>}
      </div>
      {mode === 'move' && texts.length > 0 && draft === null && dragging === 'no' && <p className="pe-hint">Glisse un texte pour le déplacer, pince pour l'agrandir, touche pour le modifier</p>}
      <div className="pe-bottom">
        {err && img && <p className="pe-error">{err}</p>}
        <SnapToggle dark snap={snap} onChange={setSnap} disabled={busy} />
        <HdToggle dark hd={hd} onChange={setHd} disabled={busy} />
        <div className="composer">
          <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Ajouter une légende…" maxLength={1000} />
          <button className="send" onClick={send} disabled={busy || !img} aria-label="Envoyer la photo">{busy ? <span className="spinner" /> : <IconSend />}</button>
        </div>
      </div>

      {draft && <div className="pe-typing" onPointerDown={(e) => { if (e.target === e.currentTarget) commitDraft() }}>
        <div className="pe-top">
          <button className="pe-btn" onClick={cancelDraft} aria-label="Annuler la saisie"><IconClose size={22} /></button>
          <span className="pe-spacer" />
          <button className={`pe-btn pe-box${draft.box ? ' on' : ''}`} onClick={() => setDraft({ ...draft, box: !draft.box })} aria-label="Texte sur fond de couleur" aria-pressed={draft.box}>A</button>
          <button className="btn primary pe-ok" onClick={commitDraft}>OK</button>
        </div>
        <Colors color={draft.color} onPick={pickColor} />
        <div className="pe-typing-zone" onPointerDown={(e) => { if (e.target === e.currentTarget) commitDraft() }}>
          <textarea autoFocus value={draft.text} maxLength={300} rows={1} placeholder="Ton texte…" enterKeyHint="enter"
            onChange={(e) => setDraft({ ...draft, text: e.target.value })}
            onFocus={(e) => { const n = e.target.value.length; e.target.setSelectionRange(n, n) }}
            className={draft.box ? 'box' : ''}
            style={{ fontSize: draftPx, color: draft.box ? ink(draft.color) : draft.color, background: draft.box ? draft.color : undefined,
              WebkitTextStroke: draft.box ? undefined : `${Math.max(1, draftPx / 14)}px ${draft.color === '#111111' ? '#fff' : '#000'}` }} />
        </div>
        <SizeSlider value={toSlider(draft.scale)} onChange={(v) => setDraft({ ...draft, scale: fromSlider(v) })} label="Taille du texte" preview={<b className="pe-aa">A</b>} />
      </div>}
    </div>
  )
}

function Colors({ color, onPick }: { color: string; onPick: (c: string) => void }) {
  return <div className="pe-colors">
    {COLORS.map((c) => <button key={c} className={`pe-color${c === color ? ' on' : ''}`} style={{ background: c }} onClick={() => onPick(c)} aria-label={`Couleur ${c}`} />)}
  </div>
}

/** Curseur vertical à gauche (façon Snap/Insta) : glisser vers le haut = plus grand. */
function SizeSlider({ value, onChange, label, preview }: { value: number; onChange: (v: number) => void; label: string; preview: React.ReactNode }) {
  return <div className="pe-size">
    {preview}
    <input type="range" min={0} max={100} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
  </div>
}
