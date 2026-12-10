import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase, type Message } from '../lib/supabase'
import { useDecrypted } from '../lib/e2ee'
import { readCache, writeCache } from '../lib/network'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { Photo, Lightbox } from '../components/Photo'
import { photoBytes, photoName, saveFile, type PhotoRef } from '../lib/media'
import { zip, type ZipEntry } from '../lib/zip'
import { EmptyState } from '../components/EmptyState'
import { IconDownload, IconImage } from '../components/Icons'
import { ask, notify } from '../components/Dialog'
import { useMe } from '../lib/auth'
import { isHiddenSnap, loadSeen, useSnapVersion } from '../lib/snaps'

/** Toutes les photos d'une conversation (déchiffrées sur le téléphone) */
export default function MediaGallery() {
  const { id = '' } = useParams()
  const [rows, setRows] = useState<Message[]>(() => readCache<Message[]>(`media:${id}`, []))
  const [loaded, setLoaded] = useState(false)
  const [view, setView] = useState<PhotoRef | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const me = useMe()
  useSnapVersion()
  useEffect(() => { loadSeen(id) }, [id])
  useEffect(() => {
    supabase.from('messages').select('*').eq('conversation_id', id).eq('has_media', true)
      .order('created_at', { ascending: false }).limit(500)
      .then(({ data }) => { if (data) { setRows(data as Message[]); writeCache(`media:${id}`, data) } setLoaded(true) })
  }, [id])
  const plainOf = useDecrypted(rows)
  // photos / vidéos pas encore ouvertes : pas dans la galerie non plus
  const shots = rows.flatMap((m) => { const p = plainOf(m)?.photo; return p && !isHiddenSnap(m, me) ? [{ p, at: m.created_at }] : [] })
  const photos = shots.map((s) => s.p)
  const dates = new Map(shots.map((s) => [s.p.path, s.at]))
  const dateOf = (p: PhotoRef) => dates.get(p.path)

  // Tout télécharger : chaque photo est déchiffrée ici, puis rangée dans un seul .zip (une seule demande de téléchargement)
  const saveAll = async () => {
    if (progress || !shots.length) return
    if (!(await ask(`Télécharger les ${shots.length} photo${shots.length > 1 ? 's' : ''} (un fichier .zip) ?`))) return
    const list = [...shots].reverse()  // de la plus ancienne à la plus récente
    const files: ZipEntry[] = []
    let failed = 0
    setProgress({ done: 0, total: list.length })
    try {
      for (let i = 0; i < list.length; i += 4) {
        const batch = await Promise.all(list.slice(i, i + 4).map((s) => photoBytes(s.p).catch(() => null)))
        batch.forEach((b, j) => { const s = list[i + j]; if (b) files.push({ name: photoName(s.p, s.at), data: b, date: new Date(s.at) }); else failed++ })
        setProgress({ done: Math.min(list.length, i + 4), total: list.length })
      }
      if (!files.length) return notify('Aucune photo n\'a pu être déchiffrée.')
      const d = new Date()
      saveFile(zip(files), `LePtiGrp-photos-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.zip`)
      if (failed) notify(`${failed} photo${failed > 1 ? 's' : ''} indisponible${failed > 1 ? 's' : ''} (pas dans l'archive).`)
    } finally { setProgress(null) }
  }

  return (
    <Screen header={<><BackButton to={`/c/${id}/settings`} /><h1>Médias</h1>
      {photos.length > 0
        ? <button className="icon-btn" onClick={saveAll} disabled={!!progress} aria-label="Tout télécharger"><IconDownload /></button>
        : <span className="icon-btn" />}</>}>
      {progress && <div className="dl-progress fade-in" role="status">
        <span>Préparation des photos… {progress.done} / {progress.total}</span>
        <span className="dl-bar"><span style={{ width: `${(100 * progress.done) / progress.total}%` }} /></span>
      </div>}
      {loaded && !photos.length && <EmptyState icon={<IconImage size={34} />} title="Aucune photo" text="Les photos et vidéos envoyées dans cette conversation apparaîtront ici." />}
      <div className="media-grid">
        {photos.map((p) => <Photo key={p.path} photo={p} square onOpen={() => setView(p)} />)}
      </div>
      <Lightbox photo={view} photos={[...photos].reverse()} onClose={() => setView(null)} dateOf={dateOf} />
    </Screen>
  )
}
