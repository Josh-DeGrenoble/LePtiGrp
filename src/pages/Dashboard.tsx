import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { ToolIcon } from '../components/ToolIcon'
import { IconChat, IconUser } from '../components/Icons'
import type { Claim } from '../lib/supabase'
import { readCache, useOnResume } from '../lib/network'
import { cachedConversations, fetchConversations } from '../lib/myConversations'
import { cachedFriends, loadFriends } from '../lib/friends'
import { TOOLS, cachedTools, isShared, itemStatus, loadTools, type ToolItem, type ToolKind } from '../lib/tools'

const KINDS: ToolKind[] = ['notes', 'accounts', 'polls', 'calendar', 'santa']
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`

/** Tableau de bord : combien de discussions, d'amis et d'éléments par outil (perso / partagés) */
export default function Dashboard() {
  const nav = useNavigate()
  const [convs, setConvs] = useState(cachedConversations)
  const [friends, setFriends] = useState(() => cachedFriends().friends.length)
  const [tools, setTools] = useState(() => Object.fromEntries(KINDS.map((k) => [k, cachedTools(k)])) as Record<ToolKind, ToolItem[]>)

  const load = () => {
    fetchConversations().then((d) => { if (d) setConvs(d) })
    loadFriends().then((r) => setFriends(r.friends.length)).catch(() => {})
    for (const k of KINDS) loadTools(k).then((l) => setTools((t) => ({ ...t, [k]: l }))).catch(() => {})
  }
  useEffect(load, []) // eslint-disable-line react-hooks/exhaustive-deps
  useOnResume(load)

  const groups = convs.filter((c) => c.is_group).length
  const unread = convs.reduce((s, c) => s + (c.unread > 0 ? 1 : 0), 0)
  // détail propre à chaque outil (lu dans le contenu gardé hors ligne par loadTools)
  const extra = (k: ToolKind, list: ToolItem[]) => {
    if (k === 'notes') {
      const left = list.reduce((s, i) => s + readCache<{ quantity: string | null; qty_kind?: string; list_claims: Claim[] }[]>(`items:${i.id}`, [])
        .filter((x) => !itemStatus(x.quantity, x.list_claims, x.qty_kind).done).length, 0)
      return left ? `${left} à faire` : null
    }
    if (k === 'calendar') { const n = list.filter((i) => i.next).length; return n ? `${n} à venir` : null }
    return null
  }
  const go = (to: string) => nav(to, { state: { from: '/tableau', root: '/' } })

  return (
    <Screen header={<><BackButton to="/" /><h1>Tableau de bord</h1></>}>
      <div className="dash-grid fade-in">
        <button className="dash-tile" onClick={() => nav('/')}>
          <span className="dash-icon"><IconChat size={20} /></span>
          <b>{convs.length}</b><span className="dash-label">Discussions</span>
          <small>{plural(groups, 'groupe')}{unread ? ` · ${unread} non lue${unread > 1 ? 's' : ''}` : ''}</small>
        </button>
        <button className="dash-tile" onClick={() => go('/friends')}>
          <span className="dash-icon"><IconUser size={20} /></span>
          <b>{friends}</b><span className="dash-label">Amis</span>
        </button>
      </div>
      <div className="dash-table fade-in">
        <div className="dash-row dash-head"><span /><span>Perso</span><span>Partagés</span><span>Total</span></div>
        {KINDS.map((k) => {
          const list = tools[k]
          const shared = list.filter(isShared).length
          const more = extra(k, list)
          return <button key={k} className="dash-row" onClick={() => go(`/${k}`)}>
            <span className="dash-name">
              <span className="dash-icon"><ToolIcon kind={k} size={18} /></span>
              <span className="dash-text"><span className="dash-label">{TOOLS[k].label}</span>{more && <small>{more}</small>}</span>
            </span>
            <span>{list.length - shared}</span><span>{shared}</span><b>{list.length}</b>
          </button>
        })}
      </div>
    </Screen>
  )
}
