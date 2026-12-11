import { useEffect, useState } from 'react'
import { EmptyState } from '../components/EmptyState'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { HeaderMenu } from '../components/HeaderMenu'
import { ToolIcon } from '../components/ToolIcon'
import { IconBack, IconLock, IconPlus } from '../components/Icons'
import type { ConvSummary } from '../lib/supabase'
import { useOnResume, useOnline } from '../lib/network'
import { cachedConversations, fetchConversations } from '../lib/myConversations'
import { tagColorsBesideAccent } from '../lib/accent'
import { TOOLS, cachedTools, isShared, loadTools, type ToolItem, type ToolKind } from '../lib/tools'

/** Page d'un outil (pense-bêtes, comptes, sondages) : tous mes éléments, rangés par partage */
export default function ToolIndex({ kind }: { kind: ToolKind }) {
  const nav = useNavigate()
  const st = useLocation().state as { from?: string; root?: string } | null
  const backTo = st?.from ?? '/'
  const [items, setItems] = useState<ToolItem[]>(() => cachedTools(kind))
  const [loaded, setLoaded] = useState(() => items.length > 0)
  const online = useOnline()
  const [convs, setConvs] = useState<ConvSummary[]>(cachedConversations)

  const load = () => {
    loadTools(kind).then(setItems).catch(() => {}).finally(() => setLoaded(true))
    fetchConversations().then((d) => { if (d) setConvs(d) })
  }
  useEffect(load, [kind]) // eslint-disable-line react-hooks/exhaustive-deps
  useOnResume(load)

  const convOf = new Map(convs.map((c) => [c.id, c]))
  // Blocs dans l'ordre : Perso, un bloc par groupe, Avec des amis, Amis (convs à deux, un sous-titre par ami).
  const nameOf = (id: string) => convOf.get(id)?.name ?? 'Discussion'
  const isDm = (i: ToolItem) => !!i.conversation_id && convOf.get(i.conversation_id)?.is_group === false
  const byName = (x: [string, ToolItem[]], y: [string, ToolItem[]]) => x[0].localeCompare(y[0], 'fr')
  const groupBy = (list: ToolItem[]) => {
    const m = new Map<string, ToolItem[]>()
    for (const i of list) m.set(i.conversation_id!, [...(m.get(i.conversation_id!) ?? []), i])
    return [...m.entries()].map(([id, l]) => [nameOf(id), l] as [string, ToolItem[]]).sort(byName)
  }
  // titre d'un groupe ou d'un ami : ouvre la conversation (retour = cette page)
  const openConv = (id: string) => nav(`/c/${id}`, { state: { from: `/${kind}`, root: st?.root } })
  const perso = items.filter((i) => !i.conversation_id && (i.participants?.length ?? 0) <= 1)
  const friends = items.filter((i) => !i.conversation_id && (i.participants?.length ?? 0) > 1)
  const groups = groupBy(items.filter((i) => i.conversation_id && !isDm(i)))
  const dms = groupBy(items.filter(isDm))
  // Perso = couleur de l'appli ; puis couleurs des tags loin de celle-ci : Avec des amis, Amis (fixes), les suivantes tournent sur les groupes
  const cPerso = 'var(--primary)'
  const [cFriends, cDm, ...cGroups] = tagColorsBesideAccent()
  const families = [
    { key: 'perso', label: 'Perso', color: cPerso, count: perso.length, subs: [['', perso]] as [string, ToolItem[]][] },
    ...groups.map(([name, l], n) => ({ key: `g${n}`, label: name, conv: l[0].conversation_id, color: cGroups[n % cGroups.length], count: l.length, subs: [['', l]] as [string, ToolItem[]][] })),
    { key: 'friends', label: 'Avec des amis', color: cFriends, count: friends.length, subs: [['', friends]] as [string, ToolItem[]][] },
    { key: 'dm', label: 'Amis', color: cDm, count: dms.reduce((t, [, l]) => t + l.length, 0), subs: dms },
  ].filter((f) => f.count > 0)

  return (
    <Screen header={<><BackButton to={backTo} /><h1>{TOOLS[kind].label}</h1><HeaderMenu /></>}>
      {!loaded && items.length === 0 && <div className="list-card skeleton-list" aria-label="Chargement…">
        {[0, 1, 2].map((i) => <div key={i} className="sk-row" style={{ animationDelay: `${i * 90}ms` }}><span className="sk sk-icon" /><span className="sk" style={{ width: `${40 + i * 15}%` }} /></div>)}
      </div>}
      {loaded && items.length === 0 && <EmptyState icon={<ToolIcon kind={kind} size={34} />} title="Rien pour l'instant"
        text="Crée le premier, pour toi seul ou à partager."
        action={<Link to={`/${kind}/new`} state={{ root: st?.root }} className="btn primary with-icon"><IconPlus size={18} /> {TOOLS[kind].newTitle}</Link>} />}
      {families.map((f) => (
        <section key={f.key} className="tool-fam fade-in" style={{ '--fam': f.color } as React.CSSProperties}>
          <h2 className="tool-fam-title">{'conv' in f && f.conv
            ? <button className="tool-fam-link" onClick={() => openConv(f.conv!)}>{f.label}<IconBack size={16} /></button>
            : <span>{f.label}</span>}<small>{f.count}</small></h2>
          {f.subs.map(([sub, list]) => (
            <div key={sub}>
              {sub && <button className="section-title tool-fam-link" onClick={() => openConv(list[0].conversation_id!)}>{sub}<IconBack size={14} /></button>}
              <div className="list-card">
                {list.map((i) => (
                  <button key={i.id} className="settings-row note-row"
                    onClick={() => nav(`/${kind}/${i.id}`, { state: { from: `/${kind}`, root: st?.root } })}>
                    <ToolIcon kind={kind} emoji={i.emoji} /><span className="note-name">{i.title}</span>
                    <small>{!online && isShared(i) && <IconLock size={12} />} {i.summary}</small>
                    <span className="chevron"><IconBack size={18} /></span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
      <Link to={`/${kind}/new`} state={{ root: st?.root }} className="fab" aria-label={TOOLS[kind].newTitle}><IconPlus size={32} /></Link>
    </Screen>
  )
}
