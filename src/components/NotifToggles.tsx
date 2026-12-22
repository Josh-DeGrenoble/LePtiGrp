import { Toggle } from './Sheet'
import { useAuth } from '../lib/auth'
import type { ToolKey } from '../lib/supabase'
import { ToolIcon } from './ToolIcon'

export type NotifPrefs = { notify_all: boolean; notify_mentions: boolean; notify_pins: boolean }

/** Réglages de notifications d'une conversation (appui long dans la liste et paramètres de la conv) */
export function NotifToggles({ prefs, onChange }: { prefs: NotifPrefs; onChange: (patch: Partial<NotifPrefs>) => void }) {
  return <>
    <Toggle label="Tous les messages" checked={prefs.notify_all} onChange={(v) => onChange({ notify_all: v })} />
    {/* sinon : seulement quand on me mentionne et/ou quand un message est épinglé */}
    {!prefs.notify_all && <div className="notif-chips fade-in">
      <span className="muted small">Seulement :</span>
      <button className={`pref-chip${prefs.notify_mentions ? ' on' : ''}`} aria-pressed={prefs.notify_mentions} onClick={() => onChange({ notify_mentions: !prefs.notify_mentions })}>Mentions</button>
      <button className={`pref-chip${prefs.notify_pins ? ' on' : ''}`} aria-pressed={prefs.notify_pins} onClick={() => onChange({ notify_pins: !prefs.notify_pins })}>Épinglés</button>
    </div>}
  </>
}

export type ActivityPrefs = { notify_tools?: ToolKey[] | null }
const TOOL_LABELS: [ToolKey, string][] = [['list', 'Pense-bêtes'], ['poll', 'Sondages'], ['ledger', 'Comptes'], ['event', 'Calendrier'], ['santa', 'Père Noël secret']]
export const ALL_TOOLS: ToolKey[] = ['list', 'poll', 'ledger', 'event', 'santa']
const KIND = { list: 'notes', poll: 'polls', ledger: 'accounts', event: 'calendar', santa: 'santa' } as const

/** Notifs du téléphone quand un outil est modifié : une puce par outil */
export function ToolNotifs({ notify, onChange }: { notify: ToolKey[]; onChange: (notify: ToolKey[]) => void }) {
  return <div className="tool-prefs">
    {TOOL_LABELS.map(([k, label]) => {
      const on = notify.includes(k)
      return <div key={k} className="tool-pref">
        <span className="tool-pref-name"><ToolIcon kind={KIND[k]} size={18} />{label}</span>
        <button className={`pref-chip${on ? ' on' : ''}`} aria-pressed={on} aria-label={`Notif ${label}`} onClick={() => onChange(on ? notify.filter((x) => x !== k) : [...notify, k])}>Notif</button>
      </div>
    })}
  </div>
}

/** Notifs des outils de la conv. Non réglé pour la conv = réglage par défaut (Paramètres). */
export function ActivityToggles({ prefs, onChange }: { prefs: ActivityPrefs; onChange: (patch: ActivityPrefs) => void }) {
  const { profile } = useAuth()
  return <ToolNotifs notify={prefs.notify_tools ?? profile?.notify_tools_default ?? ALL_TOOLS} onChange={(notify_tools) => onChange({ notify_tools })} />
}
