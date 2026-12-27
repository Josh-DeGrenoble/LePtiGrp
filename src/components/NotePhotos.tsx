import { useMemo, useRef, useState } from 'react'
import { Sheet, SheetButton } from './Sheet'
import { Photo, Lightbox } from './Photo'
import { IconCamera, IconClose, IconImage } from './Icons'
import { ask, notify } from './Dialog'
import { errMsg } from '../lib/supabase'
import { useOnline } from '../lib/network'
import { addListPhoto, deleteListPhoto, refOf, type ListPhoto } from '../lib/listPhotos'
import type { PhotoRef } from '../lib/media'

/** Vignettes d'un pense-bête ou d'un élément ; toucher = plein écran. `compact` : une seule vignette, « +2 » s'il y en a d'autres */
export function PhotoThumbs({ photos, compact }: { photos: ListPhoto[]; compact?: boolean }) {
  const refs = useMemo(() => photos.map(refOf), [photos])
  const [open, setOpen] = useState<PhotoRef | null>(null)
  if (!refs.length) return null
  return <>
    <div className={compact ? 'note-thumb' : 'note-strip'}>
      {(compact ? refs.slice(0, 1) : refs).map((r) => (
        <div key={r.path} className="note-photo"><Photo photo={r} square more={compact ? refs.length - 1 : 0} onOpen={() => setOpen(r)} /></div>
      ))}
    </div>
    <Lightbox photo={open} photos={refs} onClose={() => setOpen(null)} dateOf={(r) => photos.find((p) => r.path.endsWith(p.id))?.created_at} />
  </>
}

/** Pop-up des photos d'un élément (ou de tout le pense-bête : item null) : ajouter, voir, supprimer */
export function PhotoSheet({ listId, item, photos, onClose, onAdded, onRemoved }: {
  listId: string; item: { id: number; content: string } | null; photos: ListPhoto[]
  onClose: () => void; onAdded: (p: ListPhoto) => void; onRemoved: (id: string) => void
}) {
  const online = useOnline()
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<{ i: number; n: number } | null>(null)
  const refs = useMemo(() => photos.map(refOf), [photos])
  const [open, setOpen] = useState<PhotoRef | null>(null)

  const add = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])]
    input.value = ''  // la même photo peut être rechoisie
    if (!files.length || step) return
    try {
      for (const [i, f] of files.entries()) {
        setStep({ i: i + 1, n: files.length })
        onAdded(await addListPhoto(listId, item?.id ?? null, f))
      }
    } catch (e) { notify(errMsg(e)) } finally { setStep(null) }
  }
  const remove = async (p: ListPhoto) => {
    if (!(await ask('Supprimer cette photo ?'))) return
    try { await deleteListPhoto(p); onRemoved(p.id) } catch (e) { notify(errMsg(e)) }
  }
  const off = !online || !!step

  return <>
    <Sheet open onClose={() => { if (!step) onClose() }} title={item ? `Photos : ${item.content}` : 'Photos du pense-bête'}>
      {photos.length > 0 && <div className="note-photo-grid">
        {photos.map((p, i) => <div key={p.id} className="note-photo">
          <Photo photo={refs[i]} square onOpen={() => setOpen(refs[i])} />
          <button className="note-photo-del" disabled={off} onClick={() => remove(p)} aria-label="Supprimer la photo"><IconClose size={16} /></button>
        </div>)}
      </div>}
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => add(e.currentTarget)} />
      <input ref={gallery} type="file" accept="image/*" multiple hidden onChange={(e) => add(e.currentTarget)} />
      {step
        ? <p className="muted center"><span className="spinner" aria-hidden /> Envoi{step.n > 1 ? ` ${step.i} / ${step.n}` : ''}…</p>
        : <>
            <SheetButton icon={<IconCamera />} disabled={off} onClick={() => camera.current?.click()}>Prendre une photo</SheetButton>
            <SheetButton icon={<IconImage />} disabled={off} onClick={() => gallery.current?.click()}>Choisir dans la galerie</SheetButton>
          </>}
      {!online && <p className="muted small center">Il faut du réseau pour ajouter ou supprimer une photo.</p>}
    </Sheet>
    <Lightbox photo={open} photos={refs} onClose={() => setOpen(null)} dateOf={(r) => photos.find((p) => r.path.endsWith(p.id))?.created_at} />
  </>
}
