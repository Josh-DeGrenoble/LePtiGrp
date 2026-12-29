import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { SGroup, SRow } from './SettingsRow'
import { IconMegaphone, IconTrash } from './Icons'
import { ask, notify } from './Dialog'
import { supabase, errMsg } from '../lib/supabase'
import { removeAnnFiles } from '../lib/announcements'
import { shortDate } from '../lib/format'

type Row = { id: string; title: string; target: string | null; test: boolean; created_at: string; sent: number; seen: number }

/** /admin : écrire une annonce + les dernières envoyées (combien l'ont lue) */
export function AdminAnnouncements() {
  const nav = useNavigate()
  const [rows, setRows] = useState<Row[] | null>(null)
  const load = () => { supabase.rpc('admin_announcements').then(({ data, error }) => setRows(error ? null : (data as Row[]) ?? [])) }
  useEffect(load, [])
  if (!rows) return null  // announcements.sql pas lancé
  const del = async (r: Row) => {
    if (!(await ask(`Supprimer « ${r.title} » ? Elle disparaît chez tout le monde.`))) return
    const { data, error } = await supabase.rpc('delete_announcement', { p_id: r.id })
    if (error) return notify(errMsg(error))
    removeAnnFiles((data as string[]) ?? [])
    load()
  }
  return (
    <SGroup title="Annonces" note="Reçues dans la conv officielle « LePtiGrp », en lecture seule. Leur texte n'est pas chiffré de bout en bout.">
      <SRow icon={<IconMegaphone />} label="Nouvelle annonce" sub="À tous, par téléphone, par cercle ou au choix" onClick={() => nav('/admin/annonce')} />
      {rows.map((r) => <SRow key={r.id} icon={<span aria-hidden>📣</span>} label={r.test ? `Test : ${r.title}` : r.title}
        sub={`${shortDate(r.created_at)} · lue par ${r.seen} sur ${r.sent}${r.target ? ` · ${r.target}` : ''}`}
        right={<button className="icon-btn" onClick={() => del(r)} aria-label={`Supprimer ${r.title}`}><IconTrash size={18} /></button>} />)}
    </SGroup>
  )
}
