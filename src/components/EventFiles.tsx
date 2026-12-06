import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Sheet, SheetButton, Toggle } from './Sheet'
import { notify, ask } from './Dialog'
import { IconCamera, IconClose, IconDownload, IconImage, IconInbox, IconLock, IconMore, IconPlus } from './Icons'
import { useBackClose } from '../lib/backClose'

// pdf.js (~1 Mo) chargé seulement à l'ouverture d'un PDF
const PdfViewer = lazy(() => import('./PdfViewer'))
import { supabase, errMsg, type Profile } from '../lib/supabase'
import { readCache, writeCache, useOnline } from '../lib/network'
import {
  MAX_SIZE, VIEWABLE, type EventFile, cleanName, deleteEventFile, fileBlob, fileSize, isKept,
  saveEventFile, setFileShared, uploadEventFile,
} from '../lib/eventFiles'

const iconOf = (mime: string) => (mime === 'application/pdf' ? '📄' : mime.startsWith('image/') ? '🖼️' : mime.includes('pkpass') ? '🎫' : '📝')

/**
 * Pièces jointes d'un événement (billet, PDF, photo…).
 * `shared` : l'événement est partagé (sinon pas de case « Visible par les autres »).
 * `offline` : page verrouillée hors ligne ; on n'affiche que les fichiers déjà gardés sur le téléphone.
 */
export function EventFiles({ eventId, me, people, shared, offline }: { eventId: string; me: string; people: Profile[]; shared: boolean; offline?: boolean }) {
  const online = useOnline()
  const [files, setFiles] = useState<EventFile[]>(() => readCache<EventFile[]>(`event-files:${eventId}`, []))
  const [kept, setKept] = useState<Set<string>>(new Set())
  const [pick, setPick] = useState<File | null>(null)
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<EventFile | null>(null)
  const [view, setView] = useState<{ f: EventFile; url: string } | null>(null)
  const [pdf, setPdf] = useState<{ f: EventFile; blob: Blob } | null>(null)
  const [source, setSource] = useState(false)
  // 3 sélecteurs : appareil photo, galerie, documents du téléphone (sans accept : Android ouvre « Fichiers »)
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const docs = useRef<HTMLInputElement>(null)
  const from = (r: React.RefObject<HTMLInputElement | null>) => { setSource(false); r.current?.click() }

  const load = () => supabase.from('event_files').select('*').eq('event_id', eventId).order('created_at').then(({ data, error }) => {
    if (error || !data) return
    setFiles(data); writeCache(`event-files:${eventId}`, data)
  })
  useEffect(() => {
    if (offline) return
    load()
    const ch = supabase.channel(`event-files-${eventId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_files', filter: `event_id=eq.${eventId}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [eventId, offline]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    Promise.all(files.map(async (f) => ((await isKept(f)) ? f.id : null))).then((ids) => setKept(new Set(ids.filter(Boolean) as string[])))
  }, [files])
  useEffect(() => () => { if (view) URL.revokeObjectURL(view.url) }, [view])

  const choose = (file: File | undefined) => {
    for (const r of [camera, gallery, docs]) if (r.current) r.current.value = ''
    if (!file) return
    if (file.size > MAX_SIZE) return notify('Fichier trop gros : 10 Mo maximum.')
    setVisible(false); setPick(file)
  }
  const add = async () => {
    if (!pick || busy) return
    setBusy(true)
    try {
      const f = await uploadEventFile(eventId, pick, shared && visible)
      setFiles((l) => { const n = [...l.filter((x) => x.id !== f.id), f]; writeCache(`event-files:${eventId}`, n); return n })
      setPick(null)
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }
  const open = async (f: EventFile) => {
    try {
      if (VIEWABLE.has(f.mime)) setView({ f, url: URL.createObjectURL(await fileBlob(f)) })
      else if (f.mime === 'application/pdf') setPdf({ f, blob: await fileBlob(f) })
      else await saveEventFile(f)
    } catch (e) { notify(errMsg(e)) }
  }
  const toggleShared = async (f: EventFile, v: boolean) => {
    try {
      const n = await setFileShared(f, v)
      setFiles((l) => l.map((x) => (x.id === f.id ? n : x))); setMenu(n)
    } catch (e) { notify(errMsg(e)) }
  }
  const remove = async (f: EventFile) => {
    setMenu(null)
    if (!(await ask(`Supprimer « ${f.name} » ?`))) return
    try {
      await deleteEventFile(f)
      setFiles((l) => { const n = l.filter((x) => x.id !== f.id); writeCache(`event-files:${eventId}`, n); return n })
    } catch (e) { notify(errMsg(e)) }
  }

  const list = offline ? files.filter((f) => kept.has(f.id)) : files
  if (offline && !list.length) return null
  const who = (id: string) => (id === me ? 'Moi' : people.find((p) => p.id === id)?.display_name ?? 'Quelqu\'un')

  return <>
    <div className="section-title">{offline ? 'Fichiers disponibles hors ligne' : `Pièces jointes${list.length ? ` (${list.length})` : ''}`}</div>
    {list.length > 0 && <div className="list-card">
      {list.map((f) => (
        <div key={f.id} className="settings-row event-file">
          <button className="event-file-open" onClick={() => open(f)}>
            <span className="event-file-icon" aria-hidden>{iconOf(f.mime)}</span>
            <span className="event-file-text">
              <b>{f.name}</b>
              <span className="muted">
                {shared && <>{who(f.owner_id)} · </>}{fileSize(f.size)}
                {shared && !f.shared && <> · <IconLock size={12} /> Privé</>}
                {kept.has(f.id) && ' · hors ligne ✓'}
              </span>
            </span>
          </button>
          {f.owner_id === me && !offline && <button className="icon-btn" aria-label="Options du fichier" onClick={() => setMenu(f)}><IconMore /></button>}
        </div>
      ))}
    </div>}
    {!offline && <>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => choose(e.target.files?.[0])} />
      <input ref={gallery} type="file" accept="image/*" hidden onChange={(e) => choose(e.target.files?.[0])} />
      {/* aucun type image dans accept : sinon Chrome Android affiche d'abord un menu (appareil photo, galerie…) au lieu
          d'ouvrir directement « Fichiers ». Les images passent par Galerie. Le type est revérifié après le choix (detectType). */}
      <input ref={docs} type="file" accept="application/pdf,.pdf,application/vnd.apple.pkpass,.pkpass,text/plain,.txt" hidden onChange={(e) => choose(e.target.files?.[0])} />
      <button className="btn wide add-file" disabled={!online} onClick={() => setSource(true)}><IconPlus size={18} /> Ajouter un fichier (billet, PDF…)</button>
    </>}

    <Sheet open={source} onClose={() => setSource(false)} title="Ajouter un fichier">
      <SheetButton icon={<IconCamera />} onClick={() => from(camera)}>Appareil photo</SheetButton>
      <SheetButton icon={<IconImage />} onClick={() => from(gallery)}>Galerie</SheetButton>
      <SheetButton icon={<IconInbox />} onClick={() => from(docs)}>Mes documents</SheetButton>
    </Sheet>

    <Sheet open={!!pick} onClose={() => !busy && setPick(null)} title="Ajouter un fichier">
      {pick && <p className="event-file-pick"><span>{iconOf(pick.type)}</span><b>{cleanName(pick.name)}</b><span className="muted">· {fileSize(pick.size)}</span></p>}
      {shared && <Toggle label="Visible par les autres" checked={visible} onChange={setVisible} />}
      <p className="muted small">🔒 Chiffré sur ton téléphone avant l'envoi.{shared && !visible ? ' Toi seul pourras l\'ouvrir.' : ''}</p>
      <button className="btn primary wide" disabled={busy} onClick={add}>{busy ? 'Envoi…' : 'Ajouter'}</button>
    </Sheet>

    <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu?.name}>
      {menu && shared && <Toggle label="Visible par les autres" checked={menu.shared} onChange={(v) => toggleShared(menu, v)} />}
      {menu && <SheetButton icon={<IconDownload />} onClick={() => { const f = menu; setMenu(null); saveEventFile(f).catch((e) => notify(errMsg(e))) }}>Télécharger</SheetButton>}
      {menu && <SheetButton danger onClick={() => remove(menu)}>Supprimer le fichier</SheetButton>}
    </Sheet>

    {pdf && <Suspense fallback={null}><PdfViewer name={pdf.f.name} blob={pdf.blob} onSave={() => saveEventFile(pdf.f).catch((e) => notify(errMsg(e)))} onClose={() => setPdf(null)} /></Suspense>}
    {view && <FileViewer name={view.f.name} url={view.url} onSave={() => saveEventFile(view.f).catch((e) => notify(errMsg(e)))} onClose={() => setView(null)} />}
  </>
}

/** Image plein écran, sur fond blanc (un QR code de billet reste lisible par le scanner) */
function FileViewer({ name, url, onSave, onClose }: { name: string; url: string; onSave: () => void; onClose: () => void }) {
  useBackClose(true, onClose)
  return (
    <div className="file-viewer" role="dialog" aria-label={name}>
      <div className="file-viewer-bar">
        <button className="icon-btn" onClick={onClose} aria-label="Fermer"><IconClose size={22} /></button>
        <span>{name}</span>
        <button className="icon-btn" onClick={onSave} aria-label="Télécharger"><IconDownload size={22} /></button>
      </div>
      <ZoomImage src={url} alt={name} />
    </div>
  )
}

/** Image zoomable à deux doigts (le zoom natif de la page est bloqué), double appui = zoom / retour */
function ZoomImage({ src, alt }: { src: string; alt: string }) {
  const [v, setV] = useState({ s: 1, x: 0, y: 0 })
  const g = useRef<{ s: number; x: number; y: number; d: number; qx: number; qy: number; px: number; py: number; lastTap: number }>(
    { s: 1, x: 0, y: 0, d: 0, qx: 0, qy: 0, px: 0, py: 0, lastTap: 0 })
  const box = useRef<HTMLDivElement>(null)
  const center = () => { const r = box.current!.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 } }
  const clamp = (s: number) => Math.min(5, Math.max(1, s))
  const start = (e: React.TouchEvent, cur = v) => {
    const t = e.touches, G = g.current
    Object.assign(G, cur)
    if (t.length >= 2) {
      const mx = (t[0].clientX + t[1].clientX) / 2, my = (t[0].clientY + t[1].clientY) / 2, { cx, cy } = center()
      G.d = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
      // point de l'image sous le milieu des doigts : il doit y rester
      G.qx = (mx - cx - cur.x) / cur.s; G.qy = (my - cy - cur.y) / cur.s
    } else { G.d = 0; G.px = t[0].clientX; G.py = t[0].clientY }
  }
  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 1) {
      const now = Date.now(), G = g.current
      if (now - G.lastTap < 300) { G.lastTap = 0; setV(v.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 }); return }
      G.lastTap = now
    }
    start(e)
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const t = e.touches, G = g.current
    if (t.length >= 2 && G.d) {
      const mx = (t[0].clientX + t[1].clientX) / 2, my = (t[0].clientY + t[1].clientY) / 2, { cx, cy } = center()
      const s = clamp(G.s * Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY) / G.d)
      setV(s === 1 ? { s, x: 0, y: 0 } : { s, x: mx - cx - s * G.qx, y: my - cy - s * G.qy })
    } else if (t.length === 1 && !G.d && G.s > 1) {
      setV({ s: G.s, x: G.x + t[0].clientX - G.px, y: G.y + t[0].clientY - G.py })
    }
  }
  // un doigt levé pendant un pincement : on repart de l'état actuel avec le doigt restant
  const onTouchEnd = (e: React.TouchEvent) => { if (e.touches.length) start(e, v) }
  return (
    <div className="file-viewer-body" ref={box} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
      <img src={src} alt={alt} style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})`, transformOrigin: 'center' }} draggable={false} />
    </div>
  )
}
