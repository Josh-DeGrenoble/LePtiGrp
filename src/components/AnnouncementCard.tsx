import { Suspense, useEffect, useState } from 'react'
import { lazyOnline, OFFLINE_PDF } from '../lib/lazyOnline'
import { APK, annFileBlob, type AnnFile, type Announcement } from '../lib/announcements'
import { fileSize, VIEWABLE } from '../lib/eventFiles'
import { saveFile } from '../lib/media'
import { linkify } from '../lib/linkify'
import { isIos } from '../lib/push'
import { errMsg } from '../lib/supabase'
import { hhmm } from '../lib/format'
import { notify } from './Dialog'
import { fileIcon } from './FileCard'
import { IconDownload, IconMegaphone, IconShield } from './Icons'

const PdfViewer = lazyOnline(() => import('./PdfViewer'), (p) => { notify(OFFLINE_PDF); p.onClose() })
export const annIcon = (m: string) => (m === APK ? '🤖' : fileIcon(m))

/** Pastille « Admin » : seulement sur ce qui vient vraiment des admins de l'appli */
export const AdminBadge = () => <span className="admin-badge"><IconShield size={12} />Admin</span>

/** Une annonce, en grande carte. `local` : fichiers pas encore envoyés (aperçu avant envoi) */
export function AnnouncementCard({ a, local }: { a: Pick<Announcement, 'title' | 'body' | 'files' | 'created_at' | 'test'>; local?: Map<string, Blob> }) {
  const images = a.files.filter((f) => VIEWABLE.has(f.m)), others = a.files.filter((f) => !VIEWABLE.has(f.m))
  return (
    <article className="ann-card">
      <header><span className="ann-icon"><IconMegaphone size={17} /></span><b>{a.test ? 'Test' : 'Annonce'}</b><AdminBadge /><time>{hhmm(new Date(a.created_at))}</time></header>
      {images.map((f) => <AnnImage key={f.p} f={f} blob={local?.get(f.p)} />)}
      <h2>{a.title}</h2>
      {a.body && <p>{linkify(a.body)}</p>}
      {others.map((f) => <AnnFileCard key={f.p} f={f} blob={local?.get(f.p)} />)}
    </article>
  )
}

function AnnImage({ f, blob }: { f: AnnFile; blob?: Blob }) {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let off = false, u = ''
    const show = (b: Blob) => { if (!off) { u = URL.createObjectURL(b); setUrl(u) } }
    if (blob) show(blob); else annFileBlob(f).then(show).catch(() => { if (!off) setFailed(true) })
    return () => { off = true; if (u) URL.revokeObjectURL(u) }
  }, [f, blob])
  if (failed) return <AnnFileCard f={f} />
  return url ? <img className="ann-img" src={url} alt={f.n} /> : <div className="ann-img sk" />
}

function AnnFileCard({ f, blob }: { f: AnnFile; blob?: Blob }) {
  const [pdf, setPdf] = useState<Blob | null>(null)
  const [busy, setBusy] = useState(false)
  const apk = f.m === APK, isPdf = f.m === 'application/pdf'
  const open = async () => {
    if (busy) return
    if (apk && isIos()) return notify('Ce fichier est une appli Android : elle ne s\'installe pas sur iPhone.')
    setBusy(true)
    try {
      const b = blob ?? await annFileBlob(f)
      if (isPdf) setPdf(b)
      else {
        saveFile(b, f.n)
        if (apk) notify('Téléchargement lancé. Touche la notification « Téléchargement terminé » pour installer l\'appli. Android peut te demander d\'autoriser l\'installation depuis ton navigateur.')
      }
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }
  return <>
    <button type="button" className="file-card ann-file" onClick={open} aria-label={`Ouvrir ${f.n}`}>
      <span className="file-icon" aria-hidden>{annIcon(f.m)}</span>
      <span className="file-text"><b>{f.n}</b><small>{busy ? 'Téléchargement…' : `${fileSize(f.s)} · ${apk ? 'Toucher pour installer' : isPdf ? 'Toucher pour ouvrir' : 'Toucher pour télécharger'}`}</small></span>
      {!isPdf && <IconDownload size={18} />}
    </button>
    {pdf && <Suspense fallback={null}><PdfViewer name={f.n} blob={pdf} onSave={() => saveFile(pdf, f.n)} onClose={() => setPdf(null)} /></Suspense>}
  </>
}
