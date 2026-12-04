import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { cachedConversations } from '../lib/myConversations'
import { phonePushLog, type PhoneLog } from '../lib/push'
import { Sheet } from './Sheet'

type Row = { id: number; at: string; event: string; message_id: number | null; conv: string | null; device: string | null; status: number | null; note: string | null }
const EVENT = { message: 'Message', pin: 'Épinglé', activity: 'Activité', member: 'Arrivée / départ', reminder: 'Rappel' } as Record<string, string>
const when = (t: number) => new Date(t).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/**
 * Historique des notifications : ce que le serveur a envoyé (ou pas, et pourquoi) sur 7 jours,
 * et ce que CE téléphone a reçu. Une notif envoyée mais pas reçue = problème du téléphone (veille, réglages Android).
 */
export function PushHistory({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState('')
  const [phone, setPhone] = useState<PhoneLog[]>([])
  useEffect(() => {
    if (!open) return
    setRows(null); setErr('')
    const me = (async () => (await supabase.auth.getSession()).data.session?.user.id)()
    me.then((uid) => supabase.from('push_log').select('*').eq('user_id', uid ?? '').order('at', { ascending: false }).limit(40))
      .then(({ data, error }) => { if (error) setErr(/push_log/.test(error.message) ? 'Historique pas encore activé : lance supabase/push-log.sql.' : error.message); setRows((data as Row[]) ?? []) })
    phonePushLog().then(setPhone)
  }, [open])
  const names = new Map(cachedConversations().map((c) => [c.id, c.name ?? '?']))
  const got = new Map(phone.filter((p) => p.mid).map((p) => [p.mid!, p]))
  return (
    <Sheet open={open} onClose={onClose} title="Historique des notifications" tall>
      <p className="muted small help">Ce que le serveur t'a envoyé ces 7 derniers jours. « Reçue ici » = arrivée sur ce téléphone.</p>
      {err && <p className="muted small help">{err}</p>}
      {rows === null ? <p className="muted small help">Chargement…</p>
        : !rows.length && !err ? <p className="muted small help">Rien pour l'instant.</p>
        : <ul className="push-log">
          {rows.map((r) => {
            const p = r.message_id ? got.get(r.message_id) : undefined
            const sent = r.status !== null && r.status >= 200 && r.status < 300
            return <li key={r.id} className={sent ? 'ok' : 'ko'}>
              <div className="push-log-head"><b>{EVENT[r.event] ?? r.event}</b>{r.conv && names.get(r.conv) ? ` · ${names.get(r.conv)}` : ''}<small>{when(Date.parse(r.at))}</small></div>
              <div className="small">{sent ? '✅' : r.status ? '❌' : '⏸️'} {r.note}{r.device ? ` · ${r.device}` : ''}</div>
              {sent && <div className="small muted">{p ? (p.shown ? '📱 Reçue ici' + (p.why ? ` (${p.why})` : '') : `📱 Reçue ici, pas affichée : ${p.why}`) : '📱 Pas reçue sur ce téléphone (ou envoyée à un autre appareil)'}</div>}
            </li>
          })}
        </ul>}
    </Sheet>
  )
}
