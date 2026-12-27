import { Fragment, useRef, useState, type CSSProperties } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { IconBell, IconDown, IconPlus, IconSun } from './Icons'
import { ReminderSheet } from './ReminderSheet'
import { ToolIcon } from './ToolIcon'
import { useBackClose } from '../lib/backClose'
import { TOOLS, cachedTools, loadTools, ymdOf, type ToolItem, type ToolKind } from '../lib/tools'

const KINDS: ToolKind[] = ['calendar', 'notes', 'accounts', 'polls', 'santa']  // ordre du menu ; la météo vient juste après le calendrier

/**
 * Flèche ▽ de l'en-tête : menu des outils (calendrier, météo, pense-bête, comptes, sondage, rappel).
 * Dans une conversation (`convId`), chaque outil liste aussi ses éléments liés à la conv, et « Nouveau » ouvre la création déjà liée à la conv.
 */
export function HeaderMenu({ convId }: { convId?: string }) {
  const nav = useNavigate()
  const { pathname, state } = useLocation()
  const btn = useRef<HTMLButtonElement>(null)
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const [linked, setLinked] = useState<Partial<Record<ToolKind, ToolItem[]>>>({})
  const [reminder, setReminder] = useState(false)

  const open = () => {
    const r = btn.current!.getBoundingClientRect()
    setPos({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right - 8) })
    if (!convId) return
    for (const k of KINDS) {
      const set = (all: ToolItem[]) => setLinked((l) => ({ ...l, [k]: inConv(k, all) }))
      set(cachedTools(k))
      loadTools(k).then(set).catch(() => {})
    }
  }
  // calendrier : seulement les événements de la conv qui arrivent dans les 2 semaines, du plus proche au plus lointain
  const inConv = (k: ToolKind, all: ToolItem[]) => {
    const mine = all.filter((i) => i.conversation_id === convId)
    if (k !== 'calendar') return mine
    const d = new Date(); d.setDate(d.getDate() + 14)
    const limit = ymdOf(d)
    return mine.filter((i) => i.next && i.next <= limit).sort((a, b) => a.next!.localeCompare(b.next!))
  }
  const close = () => setPos(null)
  useBackClose(!!pos, close)
  // Les outils sont des pages sœurs : passer de l'un à l'autre remplace la page (pas d'empilement)
  // et le retour ramène toujours à la page d'origine (la conv, ou la liste des convs)
  const inTool = /^\/(notes|accounts|polls|calendar|santa|meteo)(\/|$)/.test(pathname)
  const st = state as { root?: string; from?: string } | null
  const fromOk = st?.from && !/^\/(notes|accounts|polls|calendar|santa|meteo)(\/|$)/.test(st.from) ? st.from : undefined
  const root = inTool ? st?.root ?? fromOk ?? '/' : pathname
  const go = (to: string) => { close(); nav(to, { replace: inTool, state: { from: root, root } }) }

  return <>
    <button ref={btn} className={`icon-btn hmenu-btn${pos ? ' on' : ''}`} onClick={() => (pos ? close() : open())}
      aria-label="Outils" aria-expanded={!!pos}><IconDown /></button>
    {pos && <>
      <div className="hmenu-backdrop" onClick={close} />
      <div className="hmenu" style={pos} role="menu">
        {KINDS.map((k) => <Fragment key={k}><div className="hmenu-group">
          <button className="hmenu-item" onClick={() => go(`/${k}`)}><ToolIcon kind={k} /><span>{TOOLS[k].label}</span></button>
          {convId && <div className="hmenu-sub">
            {(linked[k] ?? []).map((i) => (
              <button key={i.id} className="hmenu-subitem" onClick={() => go(`/${k}/${i.id}`)}><span>{i.title}</span></button>
            ))}
            <button className="hmenu-subitem hmenu-new" onClick={() => go(`/${k}/new?conv=${convId}`)}><IconPlus size={18} /><span>Nouveau</span></button>
          </div>}
        </div>
        {k === 'calendar' && <div className="hmenu-group"><button className="hmenu-item" onClick={() => go('/meteo')}><IconSun size={22} /><span>Météo</span></button></div>}
        </Fragment>)}
        <button className="hmenu-item" onClick={() => { close(); setReminder(true) }}><IconBell /><span>Rappel</span></button>
      </div>
    </>}
    <ReminderSheet open={reminder} onClose={() => setReminder(false)} convId={convId} />
  </>
}
