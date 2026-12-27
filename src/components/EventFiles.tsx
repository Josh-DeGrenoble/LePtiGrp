import { Suspense, useEffect, useRef, useState } from 'react'
import { lazyOnline, OFFLINE_PDF } from '../lib/lazyOnline'
import { Sheet, SheetButton, Toggle } from './Sheet'
import { notify, ask } from './Dialog'
import { IconCamera, IconClip, IconClose, IconDownload, IconImage, IconInbox, IconLock, IconMore, IconPlus } from './Icons'
import { useBackClose } from '../lib/backClose'
import { ZoomImage } from './ZoomImage'

// pdf.js (~1 Mo) chargé seulement à l'ouverture d'un PDF
const PdfViewer = lazyOnline(() => import('./PdfViewer'), (p) => { notify(OFFLINE_PDF); p.onClose() })
import { supabase, errMsg, type Profile, liveChannel } from '../lib/supabase'
import { readCache, writeCache, useOnline } from '../lib/network'
import {
  MAX_FILES, MAX_SIZE, VIEWABLE, type EventFile, cleanName, deleteEventFile, fileBlob, fileError, fileSize, isKept,
  saveEventFile, setFileShared, uploadEventFile,
} from '../lib/eventFiles'

const iconOf = (mime: string) => (mime === 'application/pdf' ? '📄' : mime.startsWith('image/') ? '🖼️' : mime.includes('pkpass') ? '🎫' : '📝')

/**
 * Pièces jointes d'un événement (billet, PDF, photo…).
 * `shared` : l'événement est partagé (sinon pas de case « Montrer aux autres »).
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

  const load = () => supabase.from('event_files').select('*').eq('event_id', eventId).order('created_at').then(({ data, error }) => {
    if (error || !data) return
    setFiles(data); writeCache(`event-files:${eventId}`, data)
  })
  useEffect(() => {
    if (offline) return
    load()
    const ch = liveChannel(`event-files-${eventId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_files', filter: `event_id=eq.${eventId}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [eventId, offline]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    Promise.all(files.map(async (f) => ((await isKept(f)) ? f.id : null))).then((ids) => setKept(new Set(ids.filter(Boolean) as string[])))
  }, [files])
  useEffect(() => () => { if (view) URL.revokeObjectURL(view.url) }, [view])

  const choose = (file: File) => {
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
      <button className="btn wide add-file" disabled={!online} onClick={() => setSource(true)}><IconPlus size={18} /> Ajouter un fichier (billet, PDF…)</button>
    </>}

    <FileSource open={source} onClose={() => setSource(false)} onFile={choose} />

    <Sheet open={!!pick} onClose={() => !busy && setPick(null)} title="Ajouter un fichier">
      {pick && <p className="event-file-pick"><span>{iconOf(pick.type)}</span><b>{cleanName(pick.name)}</b><span className="muted">· {fileSize(pick.size)}</span></p>}
      {shared && <Toggle label="Montrer aux autres" checked={visible} onChange={setVisible} />}
      <p className="muted small">🔒 Chiffré sur ton téléphone avant l'envoi.{shared && !visible ? ' Toi seul pourras l\'ouvrir.' : ''}</p>
      <button className="btn primary wide" disabled={busy} onClick={add}>{busy ? 'Envoi…' : 'Ajouter'}</button>
    </Sheet>

    <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu?.name}>
      {menu && shared && <Toggle label="Montrer aux autres" checked={menu.shared} onChange={(v) => toggleShared(menu, v)} />}
      {menu && <SheetButton icon={<IconDownload />} onClick={() => { const f = menu; setMenu(null); saveEventFile(f).catch((e) => notify(errMsg(e))) }}>Télécharger</SheetButton>}
      {menu && <SheetButton danger onClick={() => remove(menu)}>Supprimer le fichier</SheetButton>}
    </Sheet>

    {pdf && <Suspense fallback={null}><PdfViewer name={pdf.f.name} blob={pdf.blob} onSave={() => saveEventFile(pdf.f).catch((e) => notify(errMsg(e)))} onClose={() => setPdf(null)} /></Suspense>}
    {view && <FileViewer name={view.f.name} url={view.url} onSave={() => saveEventFile(view.f).catch((e) => notify(errMsg(e)))} onClose={() => setView(null)} />}
  </>
}

/** Choix d'un fichier : appareil photo, galerie ou documents du téléphone */
function FileSource({ open, onClose, onFile }: { open: boolean; onClose: () => void; onFile: (f: File) => void }) {
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const docs = useRef<HTMLInputElement>(null)
  const from = (r: React.RefObject<HTMLInputElement | null>) => { onClose(); r.current?.click() }
  const change = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''  // rechoisir le même fichier doit marcher
    if (file) onFile(file)
  }
  return <>
    <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={change} />
    <input ref={gallery} type="file" accept="image/*" hidden onChange={change} />
    {/* aucun type image dans accept : sinon Chrome Android affiche d'abord un menu (appareil photo, galerie…) au lieu
        d'ouvrir directement « Fichiers ». Les images passent par Galerie. Le type est revérifié après le choix (detectType). */}
    <input ref={docs} type="file" accept="application/pdf,.pdf,application/vnd.apple.pkpass,.pkpass,text/plain,.txt" hidden onChange={change} />
    <Sheet open={open} onClose={onClose} title="Ajouter un fichier">
      <SheetButton icon={<IconCamera />} onClick={() => from(camera)}>Appareil photo</SheetButton>
      <SheetButton icon={<IconImage />} onClick={() => from(gallery)}>Galerie</SheetButton>
      <SheetButton icon={<IconInbox />} onClick={() => from(docs)}>Mes documents</SheetButton>
    </Sheet>
  </>
}

/** Fichier choisi pendant la création : envoyé une fois l'événement créé */
export type NewFile = { id: string; file: File; shared: boolean }

/** Pièces jointes d'un événement en cours de création. `shared` : l'événement sera partagé (case « Montrer aux autres »). */
export function NewEventFiles({ value, onChange, shared }: { value: NewFile[]; onChange: (update: (l: NewFile[]) => NewFile[]) => void; shared: boolean }) {
  const online = useOnline()
  const [source, setSource] = useState(false)
  const choose = async (file: File) => {
    const error = await fileError(file)
    if (error) return notify(error)
    onChange((l) => [...l, { id: crypto.randomUUID(), file, shared: false }])
  }
  return <div className="ef-card">
    <button type="button" className="ef-row ef-file-add" disabled={!online || value.length >= MAX_FILES} onClick={() => setSource(true)}>
      <IconClip size={20} /><span className="ef-label">Pièces jointes{!online && <small className="muted"> avec du réseau</small>}</span><IconPlus size={18} />
    </button>
    {value.map((f) => (
      <div key={f.id} className="ef-file">
        <div className="ef-file-head">
          <span className="event-file-icon" aria-hidden>{iconOf(f.file.type)}</span>
          <span className="event-file-text"><b>{cleanName(f.file.name)}</b><span className="muted">{fileSize(f.file.size)}</span></span>
          <button type="button" className="icon-btn" aria-label={`Retirer ${cleanName(f.file.name)}`} onClick={() => onChange((l) => l.filter((x) => x.id !== f.id))}><IconClose /></button>
        </div>
        {shared && <Toggle label="Montrer aux autres" checked={f.shared} onChange={(v) => onChange((l) => l.map((x) => (x.id === f.id ? { ...x, shared: v } : x)))} />}
      </div>
    ))}
    {value.length > 0 && !shared && <p className="muted small ef-hint">Pour les montrer aux autres, partage d'abord l'événement ci-dessous.</p>}
    <FileSource open={source} onClose={() => setSource(false)} onFile={choose} />
  </div>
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
