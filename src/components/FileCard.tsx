import { Suspense, useState } from 'react'
import { lazyOnline, OFFLINE_PDF } from '../lib/lazyOnline'
import { chatFileBlob, saveChatFile, type FileRef } from '../lib/media'
import { fileSize } from '../lib/eventFiles'
import { errMsg } from '../lib/supabase'
import { notify } from './Dialog'
import { IconDownload } from './Icons'

const PdfViewer = lazyOnline(() => import('./PdfViewer'), (p) => { notify(OFFLINE_PDF); p.onClose() })
export const fileIcon = (mime: string) => (mime === 'application/pdf' ? '📄' : mime.startsWith('image/') ? '🖼️' : mime.includes('pkpass') ? '🎫' : '📝')

/** Fichier joint dans le chat : PDF ouvert dans l'appli, les autres types téléchargés (extension imposée par le type vérifié) */
export function FileCard({ f }: { f: FileRef }) {
  const [pdf, setPdf] = useState<Blob | null>(null)
  const [busy, setBusy] = useState(false)
  const open = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (f.m === 'application/pdf') setPdf(await chatFileBlob(f))
      else await saveChatFile(f)
    } catch (e) { notify(errMsg(e)) } finally { setBusy(false) }
  }
  return <>
    <button type="button" className="file-card" onClick={(e) => { e.stopPropagation(); open() }} aria-label={`Ouvrir ${f.n}`}>
      <span className="file-icon" aria-hidden>{fileIcon(f.m)}</span>
      <span className="file-text"><b>{f.n}</b><small>{busy ? 'Ouverture…' : `${fileSize(f.s)} · ${f.m === 'application/pdf' ? 'Toucher pour ouvrir' : 'Toucher pour télécharger'}`}</small></span>
      {f.m !== 'application/pdf' && <IconDownload size={18} />}
    </button>
    {pdf && <Suspense fallback={null}><PdfViewer name={f.n} blob={pdf} onSave={() => saveChatFile(f).catch((e) => notify(errMsg(e)))} onClose={() => setPdf(null)} /></Suspense>}
  </>
}
