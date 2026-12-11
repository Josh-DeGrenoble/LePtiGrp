import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Stats = Record<string, number | null> & { per_day?: number[] }
const fr = (n: number | null | undefined) => (n ?? 0).toLocaleString('fr-FR')

/** Admin seulement : chiffres clés de l'appli (compteurs, jamais de contenu) — RPC app_stats (supabase/stats.sql) */
export function AdminStats() {
  const [s, setS] = useState<Stats | null>(null)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    supabase.rpc('app_stats').then(({ data, error }) => { if (error) setMissing(true); else setS(data as Stats) })
  }, [])
  if (missing) return <p className="muted small help">Statistiques indisponibles : lance supabase/stats.sql.</p>
  if (!s) return null
  const days = (s.per_day ?? []) as number[]
  const max = Math.max(1, ...days)
  const Tile = ({ n, label, sub }: { n: number | null | undefined; label: string; sub?: string }) => (
    <div className="stat-tile"><b>{fr(n)}</b><span>{label}</span>{sub && <small>{sub}</small>}</div>
  )
  // outils : une ligne par outil, en colonnes (nombre, détail)
  const tools: [string, number | null | undefined, string][] = [
    ['Pense-bêtes', s.lists, `${fr(s.list_items)} éléments`],
    ['Comptes', s.ledgers, `${fr(s.expenses)} dépenses`],
    ['Sondages', s.polls, `${fr(s.votes)} votes`],
    ['Événements', s.events, `${fr(s.events_coming)} à venir`],
  ]
  return <>
    <section className="sgroup">
      <h2 className="sgroup-title">En bref</h2>
      <div className="stat-grid">
        <Tile n={s.users} label="comptes" sub={`+${fr(s.users_new_7d)} en 7 j`} />
        <Tile n={s.writers_7d} label="actifs 7 j" />
        <Tile n={s.messages_7d} label="messages 7 j" />
        <Tile n={s.groups} label="groupes" sub={`${fr(s.dms)} convs à deux`} />
      </div>
      {days.length > 0 && <div className="stat-chart" aria-label="Messages par jour sur 14 jours">
        {days.map((n, i) => <span key={i} title={`${n} message${n > 1 ? 's' : ''}`}><i style={{ height: `${Math.max(3, (100 * n) / max)}%` }} /></span>)}
      </div>}
      {days.length > 0 && <div className="sgroup-note">Messages par jour, 14 derniers jours (max {fr(max)}).</div>}
    </section>
    <section className="sgroup">
      <h2 className="sgroup-title">Outils</h2>
      <div className="stat-table">
        {tools.map(([label, n, sub]) => <div key={label} className="stat-row"><span>{label}</span><b>{fr(n)}</b><small>{sub}</small></div>)}
      </div>
    </section>
  </>
}
