import { useEffect, useRef, useState } from 'react'
import { GlobalWorkerOptions, getDocument, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { IconClose, IconDownload } from './Icons'
import { useBackClose } from '../lib/backClose'

GlobalWorkerOptions.workerSrc = workerUrl
const MAX_PAGES = 30
const MIN = 1, MAX = 4
const clamp = (z: number) => Math.min(MAX, Math.max(MIN, z))

/**
 * PDF affiché dans l'appli (pdf.js) : chaque page est dessinée dans une image (canvas), sur fond blanc.
 * Pas de calque de liens, de formulaires ni de scripts : le PDF ne peut rien exécuter ni ouvrir.
 * Le fichier arrive déjà déchiffré (Blob local), rien ne repart sur le réseau.
 * Zoom : à deux doigts (le zoom du navigateur est bloqué partout, on le refait ici) ou boutons − / +.
 * Pendant le geste, simple agrandissement CSS ; au lâcher, les pages sont redessinées nettes à la nouvelle taille.
 */
export default function PdfViewer({ name, blob, onSave, onClose }: { name: string; blob: Blob; onSave: () => void; onClose: () => void }) {
  useBackClose(true, onClose)
  const box = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState(false)
  const [zoom, setZoom] = useState(1)
  const zoomRef = useRef(1)
  zoomRef.current = zoom

  useEffect(() => {
    let alive = true
    let task: ReturnType<typeof getDocument> | null = null
    blob.arrayBuffer()
      .then((buf) => { task = getDocument({ data: new Uint8Array(buf), enableXfa: false, stopAtErrors: false }); return task.promise })
      .then((d) => { if (alive) setDoc(d) })
      .catch(() => { if (alive) setError(true) })
    return () => { alive = false; task?.destroy() }
  }, [blob])

  // (re)dessine les pages à la largeur de l'écran × zoom, en pixels réels de l'écran ; chaque page est remplacée
  // en place (pas d'écran vide ni de saut pendant qu'on lit)
  useEffect(() => {
    const el = box.current, sc = scroller.current
    if (!doc || !el || !sc) return
    let cancelled = false
    const tasks: { cancel: () => void }[] = []
    ;(async () => {
      const width = (sc.clientWidth - 16) * zoom
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      // tout de suite : pages existantes à la nouvelle taille (floues un instant), puis nettes une par une
      for (const c of el.querySelectorAll('canvas')) c.style.width = `${Math.floor(width)}px`
      for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES) && !cancelled; n++) {
        const page = await doc.getPage(n)
        const base = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: (width / base.width) * dpr })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height)
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`
        const task = page.render({ canvas, viewport, background: '#fff' })
        tasks.push(task)
        await task.promise.catch(() => {})
        if (cancelled) return
        const old = el.querySelector(`canvas[data-page="${n}"]`)
        canvas.dataset.page = String(n)
        if (old) old.replaceWith(canvas); else el.appendChild(canvas)
      }
      if (!cancelled && doc.numPages > MAX_PAGES && !el.querySelector('.pdf-more')) {
        const more = document.createElement('p')
        more.className = 'pdf-more'
        more.textContent = `${doc.numPages - MAX_PAGES} page(s) de plus : télécharge le fichier pour tout voir.`
        el.appendChild(more)
      }
    })().catch(() => setError(true))
    return () => { cancelled = true; tasks.forEach((t) => t.cancel()) }
  }, [doc, zoom])

  /** Nouveau zoom en gardant sous le point (x, y) de l'écran le même endroit du document */
  const zoomAt = (next: number, x?: number, y?: number) => {
    const sc = scroller.current, el = box.current
    if (!sc || !el) return
    next = clamp(next)
    const ratio = next / zoomRef.current
    if (ratio === 1) return
    const r = sc.getBoundingClientRect()
    const mx = (x ?? r.left + r.width / 2) - r.left, my = (y ?? r.top + r.height / 2) - r.top
    const left = (sc.scrollLeft + mx) * ratio - mx, top = (sc.scrollTop + my) * ratio - my
    for (const c of el.querySelectorAll('canvas')) c.style.width = `${parseFloat(c.style.width) * ratio}px`
    sc.scrollLeft = left; sc.scrollTop = top
    setZoom(next)
  }

  // Pincer à deux doigts : agrandissement CSS pendant le geste, vrai zoom au lâcher
  useEffect(() => {
    const sc = scroller.current, el = box.current
    if (!sc || !el) return
    let start: { d: number; x: number; y: number } | null = null
    let ratio = 1
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const mid = (t: TouchList) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 })
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return
      const m = mid(e.touches), r = sc.getBoundingClientRect()
      start = { d: dist(e.touches), ...m }
      ratio = 1
      el.style.transformOrigin = `${sc.scrollLeft + m.x - r.left}px ${sc.scrollTop + m.y - r.top}px`
    }
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2) return
      e.preventDefault()
      ratio = clamp(zoomRef.current * dist(e.touches) / start.d) / zoomRef.current
      el.style.transform = `scale(${ratio})`
    }
    const onEnd = (e: TouchEvent) => {
      if (!start || e.touches.length >= 2) return
      const s = start; start = null
      el.style.transform = ''; el.style.transformOrigin = ''
      zoomAt(zoomRef.current * ratio, s.x, s.y)
    }
    sc.addEventListener('touchstart', onStart, { passive: true })
    sc.addEventListener('touchmove', onMove, { passive: false })
    sc.addEventListener('touchend', onEnd)
    sc.addEventListener('touchcancel', onEnd)
    return () => {
      sc.removeEventListener('touchstart', onStart); sc.removeEventListener('touchmove', onMove)
      sc.removeEventListener('touchend', onEnd); sc.removeEventListener('touchcancel', onEnd)
    }
  }, [doc]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="file-viewer" role="dialog" aria-label={name}>
      <div className="file-viewer-bar">
        <button className="icon-btn" onClick={onClose} aria-label="Fermer"><IconClose size={22} /></button>
        <span>{name}</span>
        {doc && <>
          <button className="icon-btn pdf-zoom" disabled={zoom <= MIN} onClick={() => zoomAt(zoom / 1.5)} aria-label="Dézoomer">−</button>
          <button className="icon-btn pdf-zoom" disabled={zoom >= MAX} onClick={() => zoomAt(zoom * 1.5)} aria-label="Zoomer">+</button>
        </>}
        <button className="icon-btn" onClick={onSave} aria-label="Télécharger"><IconDownload size={22} /></button>
      </div>
      {error
        ? <div className="file-viewer-body"><p className="pdf-more">Impossible d'afficher ce PDF ici. Utilise le bouton de téléchargement en haut à droite.</p></div>
        : <div ref={scroller} className="pdf-pages">{!doc && <p className="pdf-more">Ouverture…</p>}<div ref={box} className="pdf-list" /></div>}
    </div>
  )
}
