import { useEffect, useMemo, useRef, useState } from 'react'
import { Sheet } from './Sheet'
import { notify } from './Dialog'

type Group = { key: string; name: string; list: [string, string][] }
let data: Promise<Group[]> | null = null
// hors précache : hors ligne et jamais ouverte, la liste n'est pas là (on réessaiera à la prochaine ouverture)
const load = () => (data ??= import('../data/emojis-fr.json').then((m) => m.default as Group[]).catch((e) => { data = null; throw e }))

const RECENT = 'emoji-recent'
const recents = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT) ?? '[]') } catch { return [] } }
export function rememberEmoji(e: string) {
  localStorage.setItem(RECENT, JSON.stringify([e, ...recents().filter((x) => x !== e)].slice(0, 24)))
}
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

/** Tous les smileys : recherche en français, catégories, récents (sur cet appareil) */
export function EmojiPicker({ open, onClose, onPick, picked }: { open: boolean; onClose: () => void; onPick: (e: string) => void; picked?: string }) {
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [q, setQ] = useState('')
  const [recent, setRecent] = useState(recents)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) { setRecent(recents()); setQ(''); load().then(setGroups).catch(() => notify('Liste des emojis indisponible hors ligne (les récents restent là).')) } }, [open])

  const found = useMemo(() => {
    const terms = norm(q).split(/\s+/).filter(Boolean)
    if (!terms.length || !groups) return null
    return groups.flatMap((g) => g.list).filter(([, w]) => terms.every((t) => w.includes(t))).map(([e]) => e)
  }, [q, groups])

  const pick = (e: string) => { rememberEmoji(e); onPick(e) }
  const jump = (key: string) => box.current?.querySelector(`[data-group="${key}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  const grid = (list: string[]) => <div className="emoji-grid">
    {list.map((e) => <button key={e} className={`emoji-cell${picked === e ? ' on' : ''}`} onClick={() => pick(e)}>{e}</button>)}
  </div>

  return (
    <Sheet open={open} onClose={onClose} title="Réagir" form tall>
      <div className="emoji-picker" ref={box}>
        <div className="emoji-head">
          <input type="search" placeholder="Rechercher (chat, fête, cœur…)" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" />
          {!found && groups && <div className="emoji-tabs">
            {recent.length > 0 && <button onClick={() => jump('recent')} aria-label="Récents">🕘</button>}
            {groups.map((g) => <button key={g.key} onClick={() => jump(g.key)} aria-label={g.name}>{g.list[0]?.[0]}</button>)}
          </div>}
        </div>
        {!groups ? <p className="muted small help">Chargement…</p>
          : found ? (found.length ? grid(found) : <p className="muted small help">Aucun smiley trouvé.</p>)
          : <>
            {recent.length > 0 && <section data-group="recent"><div className="sheet-section">Récents</div>{grid(recent)}</section>}
            {groups.map((g) => <section key={g.key} data-group={g.key}><div className="sheet-section">{g.name}</div>{grid(g.list.map(([e]) => e))}</section>)}
          </>}
      </div>
    </Sheet>
  )
}
