import { useEffect, useMemo, useState } from 'react'
import { Sheet, SheetAction } from './Sheet'
import { IconPlay } from './Icons'
import { fileIcon } from './FileCard'
import { fileSize } from '../lib/eventFiles'
import { isVideoFile, VIDEO_MAX } from '../lib/media'

export type Attach = { kind: 'media' | 'file'; files: File[] }

/** Avant l'envoi de plusieurs photos, d'une vidéo ou d'un fichier : aperçu, légende, puis envoi un par un */
export function AttachSheet({ attach, onClose, onSend }: {
  attach: Attach | null; onClose: () => void
  onSend: (a: Attach, caption: string, progress: (i: number) => void) => Promise<void>
}) {
  const [caption, setCaption] = useState('')
  const [step, setStep] = useState<number | null>(null)
  useEffect(() => { if (attach) { setCaption(''); setStep(null) } }, [attach])
  const urls = useMemo(() => attach?.kind === 'media' ? attach.files.map((f) => URL.createObjectURL(f)) : [], [attach])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])
  if (!attach) return <Sheet open={false} onClose={onClose}>{null}</Sheet>
  const n = attach.files.length
  const vids = attach.kind === 'media' ? attach.files.filter(isVideoFile) : []
  const tooBig = vids.filter((f) => f.size > VIDEO_MAX)
  const busy = step !== null
  const what = attach.kind === 'file' ? 'le fichier' : vids.length === n ? (n > 1 ? `les ${n} vidéos` : 'la vidéo') : vids.length ? `les ${n} photos et vidéos` : `les ${n} photos`
  const send = async () => {
    if (busy) return
    setStep(0)
    try { await onSend(attach, caption, setStep) } finally { setStep(null) }
  }
  return (
    <Sheet form open onClose={() => !busy && onClose()} title={attach.kind === 'file' ? 'Envoyer un fichier' : n > 1 ? `${n} éléments` : vids.length ? 'Envoyer une vidéo' : 'Envoyer une photo'}>
      {attach.kind === 'file'
        ? <div className="attach-file"><span className="file-icon">{fileIcon(attach.files[0].type || 'x')}</span>
            <span className="file-text"><b>{attach.files[0].name}</b><small>{fileSize(attach.files[0].size)}</small></span></div>
        : <div className={`attach-grid${n === 1 ? ' one' : ''}`}>
            {attach.files.map((f, i) => <span key={i} className={`attach-thumb${step !== null && i < step ? ' sent' : ''}`}>
              {isVideoFile(f) ? <><video src={`${urls[i]}#t=0.3`} muted playsInline preload="metadata" /><span className="video-badge"><IconPlay size={12} />{fileSize(f.size)}</span></>
                : <img src={urls[i]} alt="" />}
            </span>)}
          </div>}
      {tooBig.length > 0 && <p className="attach-warn">Vidéo trop lourde ({tooBig.map((f) => fileSize(f.size)).join(', ')}) : 45 Mo maximum. Coupe-la ou filme en 720p.</p>}
      {vids.length > 0 && !tooBig.length && <p className="muted small">Les vidéos partent telles quelles : une minute en 1080p ≈ 20 à 40 Mo.</p>}
      <input className="attach-caption" placeholder={n > 1 ? 'Légende (envoyée après)…' : 'Ajouter une légende…'} value={caption} maxLength={4000}
        onChange={(e) => setCaption(e.target.value)} disabled={busy} />
      <SheetAction onClick={send} disabled={busy || tooBig.length === n}>
        {busy ? <><span className="spinner" aria-hidden /> Envoi{n > 1 ? ` ${Math.min(n, (step ?? 0) + 1)} / ${n}` : ''}…</> : `Envoyer ${what}`}
      </SheetAction>
    </Sheet>
  )
}
