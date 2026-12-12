import { useEffect, useMemo, useState } from 'react'
import { Sheet, SheetAction } from './Sheet'
import { IconPlay } from './Icons'
import { fileIcon } from './FileCard'
import { fileSize } from '../lib/eventFiles'
import { isVideoFile, VIDEO_INPUT_MAX } from '../lib/media'

export type Attach = { kind: 'media' | 'file'; files: File[] }

/** Avant l'envoi de plusieurs photos, d'une vidéo ou d'un fichier : aperçu, légende, puis envoi un par un */
export function AttachSheet({ attach, onClose, onSend }: {
  attach: Attach | null; onClose: () => void
  onSend: (a: Attach, caption: string, progress: (i: number, pct?: number) => void) => Promise<void>
}) {
  const [caption, setCaption] = useState('')
  const [step, setStep] = useState<number | null>(null)
  const [pct, setPct] = useState<number | null>(null)  // compression de la vidéo en cours
  useEffect(() => { if (attach) { setCaption(''); setStep(null) } }, [attach])
  const urls = useMemo(() => attach?.kind === 'media' ? attach.files.map((f) => URL.createObjectURL(f)) : [], [attach])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])
  if (!attach) return <Sheet open={false} onClose={onClose}>{null}</Sheet>
  const n = attach.files.length
  const vids = attach.kind === 'media' ? attach.files.filter(isVideoFile) : []
  const tooBig = vids.filter((f) => f.size > VIDEO_INPUT_MAX)
  const busy = step !== null
  const what = attach.kind === 'file' ? 'le fichier' : vids.length === n ? (n > 1 ? `les ${n} vidéos` : 'la vidéo') : vids.length ? `les ${n} photos et vidéos` : `les ${n} photos`
  const send = async () => {
    if (busy) return
    setStep(0)
    try { await onSend(attach, caption, (i, p) => { setStep(i); setPct(p ?? null) }) } finally { setStep(null); setPct(null) }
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
      {tooBig.length > 0 && <p className="attach-warn">Vidéo trop lourde ({tooBig.map((f) => fileSize(f.size)).join(', ')}) : coupe-la avant de l'envoyer.</p>}
      {vids.length > 0 && !tooBig.length && <p className="muted small">Les vidéos sont compressées en 720p sur ton téléphone avant l'envoi : 20 Mo maximum, environ 1 min 30.</p>}
      <input className="attach-caption" placeholder={n > 1 ? 'Légende (envoyée après)…' : 'Ajouter une légende…'} value={caption} maxLength={4000}
        onChange={(e) => setCaption(e.target.value)} disabled={busy} />
      <SheetAction onClick={send} disabled={busy || tooBig.length === n}>
        {busy ? <><span className="spinner" aria-hidden /> {pct !== null && pct < 100 ? `Compression ${pct} %` : 'Envoi'}{n > 1 ? ` ${Math.min(n, (step ?? 0) + 1)} / ${n}` : ''}…</> : `Envoyer ${what}`}
      </SheetAction>
    </Sheet>
  )
}
