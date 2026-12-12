import { useEffect, useState } from 'react'
import { IconBug, IconClose } from './Icons'
import { ask, notify } from './Dialog'
import { SGroup } from './SettingsRow'
import { supabase, errMsg } from '../lib/supabase'

type Crash = {
  id: number; message: string; stack: string | null; page: string | null; version: string | null; device: string | null
  source: string; created_at: string; profiles: { display_name: string } | null
}
const SOURCE: Record<string, string> = { boundary: 'Écran « Oups »', js: 'Erreur', promise: 'Erreur (async)', offline: 'Écriture hors ligne refusée', media: 'Vidéo (lecture / compression)' }

/** /admin : plantages remontés automatiquement par les téléphones (crash_reports, 30 derniers jours) */
export function AdminCrashes() {
  const [items, setItems] = useState<Crash[] | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const load = () => supabase.from('crash_reports').select('id, message, stack, page, version, device, source, created_at, profiles(display_name)')
    .order('created_at', { ascending: false }).limit(100)
    .then(({ data, error }) => setItems(error ? null : (data as unknown as Crash[]) ?? []))
  useEffect(() => { load() }, [])

  const remove = async (ids: number[]) => {
    if (!(await ask(ids.length > 1 ? `Effacer les ${ids.length} plantages ?` : 'Effacer ce plantage ?'))) return
    setItems((xs) => xs && xs.filter((x) => !ids.includes(x.id)))
    const { error } = await supabase.from('crash_reports').delete().in('id', ids)
    if (error) { notify(errMsg(error)); load() }
  }

  if (!items) return null
  return (
    <SGroup title={`Plantages (${items.length})`}>
      {items.length === 0 && <p className="muted small help">Aucun plantage remonté ces 30 derniers jours.</p>}
      {items.map((it) => (
        <div key={it.id} className="feedback-row">
          <span className="srow-icon small"><IconBug size={16} /></span>
          <button className="crash-row" onClick={() => setOpen(open === it.id ? null : it.id)} aria-expanded={open === it.id}>
            <small className="muted">{it.profiles?.display_name ?? '?'} · {new Date(it.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · {SOURCE[it.source] ?? it.source}</small>
            <span className="feedback-msg">{it.message}</span>
            <small className="muted">{it.page} · {it.version}</small>
            {open === it.id && <pre className="crash-stack">{it.device}{'\n\n'}{it.stack ?? 'Pas de pile.'}</pre>}
          </button>
          <button className="icon-btn" onClick={() => remove([it.id])} aria-label="Effacer"><IconClose /></button>
        </div>
      ))}
      {items.length > 1 && <button className="btn wide" onClick={() => remove(items.map((x) => x.id))}>Tout effacer</button>}
    </SGroup>
  )
}
