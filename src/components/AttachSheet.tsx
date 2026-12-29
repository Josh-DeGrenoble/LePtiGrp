import { MAX_TEXT } from '../lib/longText'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Sheet, SheetAction } from './Sheet'
import { IconPlay } from './Icons'
import { fileIcon } from './FileCard'
import { fileSize } from '../lib/eventFiles'
import { isVideoFile, VIDEO_INPUT_MAX } from '../lib/media'
import { SnapToggle, HdToggle } from './SnapToggle'

export type Attach = { kind: 'media' | 'file'; files: File[] }

/** Avant l'envoi de plusieurs photos, d'une vidéo ou d'un fichier : aperçu, légende, puis envoi un par un */
export function AttachSheet({ attach, onClose, onSend }: {
  attach: Attach | null; onClose: () => void
  onSend: (a: Attach, caption: string, progress: (i: number, pct?: number, slow?: boolean) => void, snap: boolean, hd: boolean) => Promise<void>
}) {
  const [caption, setCaption] = useState('')
  const [step, setStep] = useState<number | null>(null)
  const [pct, setPct] = useState<number | null>(null)  // compression de la vidéo en cours
  const [snap, setSnap] = useState(false)
  const [hd, setHd] = useState(false)
  const [slow, setSlow] = useState(false)  // plan B : réenregistrement en temps réel
  const sendLock = useRef(false)  // anti double appui (busy n'est à jour qu'au rendu suivant)
  useEffect(() => { if (attach) { setCaption(''); setStep(null); setSnap(false); setHd(false) } }, [attach])
  const urls = useMemo(() => attach?.kind === 'media' ? attach.files.map((f) => URL.createObjectURL(f)) : [], [attach])
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls])
  if (!attach) return <Sheet open={false} onClose={onClose}>{null}</Sheet>
  const n = attach.files.length
  const vids = attach.kind === 'media' ? attach.files.filter(isVideoFile) : []
  const tooBig = vids.filter((f) => f.size > VIDEO_INPUT_MAX)
  const busy = step !== null
  const what = attach.kind === 'file' ? 'le fichier' : vids.length === n ? (n > 1 ? `les ${n} vidéos` : 'la vidéo') : vids.length ? `les ${n} photos et vidéos` : `les ${n} photos`
  const send = async () => {
    if (busy || sendLock.current) return
    sendLock.current = true
    setStep(0)
    try { await onSend(attach, caption, (i, p, s) => { setStep(i); setPct(p ?? null); setSlow(!!s) }, snap, hd) } finally { setStep(null); setPct(null); setSlow(false); sendLock.current = false }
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
      {vids.length > 0 && !tooBig.length && <p className="muted small">{hd ? 'Vidéos envoyées telles quelles (compressées seulement au-delà de 20 Mo).' : 'Les vidéos sont compressées en 720p sur ton téléphone avant l\'envoi : 20 Mo maximum, environ 2 min.'}</p>}
      {attach.kind === 'media' && <SnapToggle snap={snap} onChange={setSnap} disabled={busy} />}
      {attach.kind === 'media' && <HdToggle hd={hd} onChange={setHd} disabled={busy} />}
      <input className="attach-caption" placeholder={n > 1 ? 'Légende (envoyée après)…' : 'Ajouter une légende…'} value={caption} maxLength={MAX_TEXT}
        onChange={(e) => setCaption(e.target.value)} disabled={busy} />
      {busy && slow && <p className="attach-warn">Compression lente sur ce téléphone (aussi longue que la vidéo) : garde l'écran allumé et l'appli ouverte.</p>}
      <SheetAction onClick={send} disabled={busy || tooBig.length === n}>
        {busy ? <><span className="spinner" aria-hidden /> {pct !== null && pct < 100 ? `Compression ${pct} %` : 'Envoi'}{n > 1 ? ` ${Math.min(n, (step ?? 0) + 1)} / ${n}` : ''}…</> : `Envoyer ${what}`}
      </SheetAction>
    </Sheet>
  )
}
