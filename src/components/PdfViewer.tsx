import { useEffect, useRef, useState } from 'react'
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { IconClose, IconDownload } from './Icons'
import { useBackClose } from '../lib/backClose'

GlobalWorkerOptions.workerSrc = workerUrl
const MAX_PAGES = 30
const ZOOMS = [1, 1.5, 2, 3]

/**
 * PDF affiché dans l'appli (pdf.js) : chaque page est dessinée dans une image (canvas), sur fond blanc.
 * Pas de calque de liens, de formulaires ni de scripts : le PDF ne peut rien exécuter ni ouvrir.
 * Le fichier arrive déjà déchiffré (Blob local), rien ne repart sur le réseau.
 */
export default function PdfViewer({ name, blob, onSave, onClose }: { name: string; blob: Blob; onSave: () => void; onClose: () => void }) {
  useBackClose(true, onClose)
  const box = useRef<HTMLDivElement>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState(false)
  const [zoom, setZoom] = useState(0)

  useEffect(() => {
    let alive = true
    let task: ReturnType<typeof getDocument> | null = null
    blob.arrayBuffer()
      .then((buf) => { task = getDocument({ data: new Uint8Array(buf), enableXfa: false, stopAtErrors: false }); return task.promise })
      .then((d) => { if (alive) setDoc(d) })
      .catch(() => { if (alive) setError(true) })
    return () => { alive = false; task?.destroy() }
  }, [blob])

  // (re)dessine les pages à la largeur de l'écran × zoom, en pixels réels de l'écran
  useEffect(() => {
    const el = box.current
    if (!doc || !el) return
    let cancelled = false
    const tasks: { cancel: () => void }[] = []
    el.replaceChildren()
    ;(async () => {
      const width = (el.clientWidth - 16) * ZOOMS[zoom]
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES) && !cancelled; n++) {
        const page = await doc.getPage(n)
        const base = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: (width / base.width) * dpr })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height)
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`
        el.appendChild(canvas)
        const task = page.render({ canvas, viewport, background: '#fff' })
        tasks.push(task)
        await task.promise.catch(() => {})
      }
      if (!cancelled && doc.numPages > MAX_PAGES) {
        const more = document.createElement('p')
        more.className = 'pdf-more'
        more.textContent = `${doc.numPages - MAX_PAGES} page(s) de plus : télécharge le fichier pour tout voir.`
        el.appendChild(more)
      }
    })().catch(() => setError(true))
    return () => { cancelled = true; tasks.forEach((t) => t.cancel()) }
  }, [doc, zoom])

  return (
    <div className="file-viewer" role="dialog" aria-label={name}>
      <div className="file-viewer-bar">
        <button className="icon-btn" onClick={onClose} aria-label="Fermer"><IconClose size={22} /></button>
        <span>{name}</span>
        {doc && <>
          <button className="icon-btn pdf-zoom" disabled={zoom === 0} onClick={() => setZoom((z) => z - 1)} aria-label="Dézoomer">−</button>
          <button className="icon-btn pdf-zoom" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom((z) => z + 1)} aria-label="Zoomer">+</button>
        </>}
        <button className="icon-btn" onClick={onSave} aria-label="Télécharger"><IconDownload size={22} /></button>
      </div>
      {error
        ? <div className="file-viewer-body"><p className="pdf-more">Impossible d'afficher ce PDF ici. Utilise le bouton de téléchargement en haut à droite.</p></div>
        : <div className="pdf-pages">{!doc && <p className="pdf-more">Ouverture…</p>}<div ref={box} className="pdf-list" /></div>}
    </div>
  )
}
