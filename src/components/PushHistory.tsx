import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { cachedConversations } from '../lib/myConversations'
import { phonePushLog, type PhoneLog } from '../lib/push'
import { Sheet } from './Sheet'
import { SGroup, SRow } from './SettingsRow'
import { IconBell } from './Icons'

type Row = { id: number; at: string; event: string; message_id: number | null; conv: string | null; user_id: string | null; device: string | null; status: number | null; note: string | null }
const EVENT = { message: 'Message', pin: 'Épinglé', activity: 'Activité', member: 'Arrivée / départ', reminder: 'Rappel', new_user: 'Nouveau compte', announcement: 'Annonce' } as Record<string, string>
const when = (t: number) => new Date(t).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/**
 * Admin seulement (espace /admin) : historique des notifications, ce que le serveur a envoyé (ou pas, et pourquoi)
 * sur 7 jours, à moi ou à tout le monde, et ce que CE téléphone a reçu.
 * Une notif envoyée mais pas reçue = problème du téléphone (veille, réglages Android).
 * La table push_log n'est lisible que par les admins (policy dans push-log.sql).
 */
export function PushHistory({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState('')
  const [phone, setPhone] = useState<PhoneLog[]>([])
  const [all, setAll] = useState(false)
  const [who, setWho] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    if (!open) return
    setRows(null); setErr('')
    ;(async () => {
      const uid = (await supabase.auth.getSession()).data.session?.user.id ?? ''
      let q = supabase.from('push_log').select('*').order('at', { ascending: false }).limit(all ? 100 : 40)
      if (!all) q = q.eq('user_id', uid)
      const { data, error } = await q
      if (error) setErr(/push_log/.test(error.message) ? 'Historique pas encore activé : lance supabase/push-log.sql.' : error.message)
      const list = (data as Row[]) ?? []
      setRows(list)
      const ids = [...new Set(list.map((r) => r.user_id).filter((x): x is string => !!x))]
      if (all && ids.length) {
        const { data: ps } = await supabase.from('profiles').select('id, display_name').in('id', ids)
        setWho(new Map((ps ?? []).map((p) => [p.id as string, p.display_name as string])))
      }
    })()
    phonePushLog().then(setPhone)
  }, [open, all])
  const names = new Map(cachedConversations().map((c) => [c.id, c.name ?? '?']))
  const got = new Map(phone.filter((p) => p.mid).map((p) => [p.mid!, p]))
  return (
    <Sheet open={open} onClose={onClose} title="Historique des notifications" tall>
      <div className="segmented">
        <button className={!all ? 'on' : ''} onClick={() => setAll(false)}>Moi</button>
        <button className={all ? 'on' : ''} onClick={() => setAll(true)}>Tout le monde</button>
      </div>
      <p className="muted small help">{all ? 'Ce que le serveur a envoyé à chacun' : "Ce que le serveur t'a envoyé"} ces 7 derniers jours. « Reçue ici » = arrivée sur ce téléphone.</p>
      {err && <p className="muted small help">{err}</p>}
      {rows === null ? <p className="muted small help">Chargement…</p>
        : !rows.length && !err ? <p className="muted small help">Rien pour l'instant.</p>
        : <ul className="push-log">
          {rows.map((r) => {
            const p = r.message_id ? got.get(r.message_id) : undefined
            const sent = r.status !== null && r.status >= 200 && r.status < 300
            return <li key={r.id} className={sent ? 'ok' : 'ko'}>
              <div className="push-log-head"><b>{EVENT[r.event] ?? r.event}</b>{all && r.user_id ? ` → ${who.get(r.user_id) ?? '?'}` : ''}{r.conv && names.get(r.conv) ? ` · ${names.get(r.conv)}` : ''}<small>{when(Date.parse(r.at))}</small></div>
              <div className="small">{sent ? '✅' : r.status ? '❌' : '⏸️'} {r.note}{r.device ? ` · ${r.device}` : ''}</div>
              {sent && <div className="small muted">{p ? (p.shown ? '📱 Reçue ici' + (p.why ? ` (${p.why})` : '') : `📱 Reçue ici, pas affichée : ${p.why}`) : '📱 Pas reçue sur ce téléphone (ou envoyée à un autre appareil)'}</div>}
            </li>
          })}
        </ul>}
    </Sheet>
  )
}

/** Section de l'espace admin qui ouvre l'historique */
export function AdminPushHistory() {
  const [open, setOpen] = useState(false)
  return (
    <SGroup title="Notifications">
      <SRow icon={<IconBell size={16} />} label="Historique des notifications" sub="Envoyées, reçues, ou pourquoi pas" onClick={() => setOpen(true)} />
      <PushHistory open={open} onClose={() => setOpen(false)} />
    </SGroup>
  )
}
