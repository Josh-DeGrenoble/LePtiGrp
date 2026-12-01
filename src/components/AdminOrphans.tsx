import { useState } from 'react'
import { IconSearch, IconTrash } from './Icons'
import { ask, notify } from './Dialog'
import { SGroup, SRow } from './SettingsRow'
import { supabase, errMsg } from '../lib/supabase'

type Orphan = { id: string; display_name: string; email: string | null; created_at: string; last_sign_in_at: string | null; convs: number }
const day = (d: string | null) => (d ? new Date(d).toLocaleDateString('fr-FR', { dateStyle: 'short' }) : 'jamais')

/** Admin : comptes créés il y a plus d'une semaine sans aucun ami (créations ratées) — supabase/orphans.sql */
export function AdminOrphans() {
  const [rows, setRows] = useState<Orphan[] | null>(null)
  const [busy, setBusy] = useState(false)

  const search = async () => {
    setBusy(true)
    const { data, error } = await supabase.rpc('admin_orphan_accounts')
    setBusy(false)
    if (error) { notify(/admin_orphan_accounts/.test(error.message) ? 'Lance d\'abord supabase/orphans.sql.' : errMsg(error)); return }
    setRows((data as Orphan[]) ?? [])
  }

  const remove = async (list: Orphan[]) => {
    const what = list.length === 1 ? `le compte « ${list[0].display_name} »` : `ces ${list.length} comptes`
    if (!(await ask(`Supprimer ${what} ? C'est définitif (comme « Supprimer mon compte »).`))) return
    setBusy(true)
    const { data, error } = await supabase.rpc('admin_delete_orphans', { ids: list.map((o) => o.id) })
    setBusy(false)
    if (error) { notify(errMsg(error)); return }
    notify(`${data ?? 0} compte${(data ?? 0) > 1 ? 's' : ''} supprimé${(data ?? 0) > 1 ? 's' : ''}.`)
    search()
  }

  return (
    <SGroup title="Comptes sans amis" note="Comptes créés il y a plus d'une semaine sans aucun ami : souvent une création de compte ratée.">
      <SRow icon={<IconSearch />} label={busy ? 'Recherche…' : rows ? `Relancer la recherche (${rows.length} trouvé${rows.length > 1 ? 's' : ''})` : 'Chercher les comptes sans amis'}
        onClick={busy ? undefined : search} chevron={false} />
      {rows?.map((o) => (
        <div key={o.id} className="feedback-row">
          <div>
            <div>{o.display_name}</div>
            <small className="muted">{o.email ?? 'sans email'} · créé le {day(o.created_at)} · vu {day(o.last_sign_in_at)}{o.convs ? ` · ${o.convs} conv${o.convs > 1 ? 's' : ''}` : ''}</small>
          </div>
          <button className="icon-btn danger" disabled={busy} onClick={() => remove([o])} aria-label="Supprimer"><IconTrash size={18} /></button>
        </div>
      ))}
      {rows && rows.length > 1 && <SRow icon={<IconTrash />} label={`Tout supprimer (${rows.length})`} danger onClick={busy ? undefined : () => remove(rows)} chevron={false} />}
    </SGroup>
  )
}
