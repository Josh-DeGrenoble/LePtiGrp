import { useEffect, useState } from 'react'
import { IconTrash } from './Icons'
import { ask, notify } from './Dialog'
import { SGroup } from './SettingsRow'
import { supabase, errMsg } from '../lib/supabase'
import { fileSize } from '../lib/eventFiles'

type Candidate = { id: string; display_name: string; email: string | null; created_at: string; reason: string }
type Run = { id: number; at: string; counts: Record<string, number>; accounts: string[] }
type Preview = { files: number; bytes: number; media_views: number }

const LABELS: Record<string, string> = {
  files_media: 'photos/vidéos', files_event_files: 'pièces jointes', files_avatars: 'photos de profil',
  media_views: 'vus', cron_runs: 'lignes cron', accounts: 'comptes',
}
const day = (s: string) => new Date(s).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: '2-digit' })

/** /admin : ménage automatique de la nuit (housekeeping.sql) : ce qui partira au prochain passage + derniers passages */
export function AdminCleanup() {
  const [cands, setCands] = useState<Candidate[] | null>(null)
  const [runs, setRuns] = useState<Run[]>([])
  const [prev, setPrev] = useState<Preview | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => {
    supabase.rpc('admin_orphan_accounts').then(({ data, error }) => setCands(error ? null : (data as Candidate[]) ?? []))
    supabase.rpc('admin_housekeeping_preview').then(({ data }) => setPrev((data as Preview) ?? null))
    supabase.from('housekeeping_log').select('*').order('at', { ascending: false }).limit(5).then(({ data }) => setRuns((data as Run[]) ?? []))
  }
  useEffect(load, [])

  const run = async () => {
    if (!(await ask(cands?.length ? `Lancer le ménage maintenant ? ${Math.min(20, cands.length)} compte(s) seront supprimés.` : 'Lancer le ménage maintenant ?'))) return
    setBusy(true)
    const { error } = await supabase.rpc('admin_run_housekeeping')
    setBusy(false)
    if (error) notify(errMsg(error)); else load()
  }

  if (!cands) return null  // housekeeping.sql / orphans.sql pas lancés
  const summary = (c: Record<string, number>) => Object.entries(c).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${LABELS[k] ?? k}`).join(' · ') || 'rien à faire'
  return (
    <SGroup title="Ménage automatique" note="Chaque nuit à 4 h 50 : fichiers sans message (plus de 7 jours), vus des messages supprimés, historique cron, comptes abandonnés (20 max). Jo, Tibo et les admins ne sont jamais supprimés.">
      {prev && <p className="muted small help">Prochain passage : {prev.files} fichier(s) orphelin(s) ({fileSize(prev.bytes)}), {prev.media_views} vu(s) inutile(s).</p>}
      <p className="small help"><b>Comptes qui seront supprimés ({cands.length})</b></p>
      {cands.length === 0 && <p className="muted small help">Aucun.</p>}
      {cands.map((c) => (
        <div key={c.id} className="feedback-row">
          <span className="srow-icon small"><IconTrash size={16} /></span>
          <span className="crash-row">
            <span className="feedback-msg">{c.display_name}</span>
            <small className="muted">{c.email} · créé le {day(c.created_at)} · {c.reason}</small>
          </span>
        </div>
      ))}
      {runs.length > 0 && <p className="small help"><b>Derniers passages</b></p>}
      {runs.map((r) => (
        <p key={r.id} className="muted small help">{day(r.at)} : {summary(r.counts)}{r.accounts.length ? ` (${r.accounts.join(', ')})` : ''}</p>
      ))}
      <button className="btn wide" onClick={run} disabled={busy}>{busy ? 'Ménage en cours…' : 'Lancer maintenant'}</button>
    </SGroup>
  )
}
