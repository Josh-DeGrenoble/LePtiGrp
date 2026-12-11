import { useEffect, useRef, useState } from 'react'
import { AVATAR_BGS, DEFAULT_BG, LOGO_CATEGORIES, emojiAvatar, parseEmojiAvatar } from '../lib/avatars'
import { Avatar } from './Avatar'
import { Sheet, SheetAction } from './Sheet'
import { IconCheck } from './Icons'

/**
 * Pop-up « Choisir un logo » : aperçu en direct, fond sur une ligne qui défile, puis logo par catégorie.
 * Rien n'est appliqué tant qu'on ne touche pas « Choisir ce logo ».
 */
export function LogoPicker({ open, value, group, onClose, onPick }: {
  open: boolean; value: string | null; group?: boolean; onClose: () => void; onPick: (url: string) => void
}) {
  const start = parseEmojiAvatar(value)
  const [bg, setBg] = useState(start?.bg ?? DEFAULT_BG)
  const [emoji, setEmoji] = useState(start?.emoji ?? LOGO_CATEGORIES[0].emojis[0])
  const [cat, setCat] = useState(LOGO_CATEGORIES[0].key)
  const bgs = useRef<HTMLDivElement>(null)
  const cats = useRef<HTMLDivElement>(null)

  // à chaque ouverture : on repart du logo actuel (ou d'un logo par défaut)
  useEffect(() => {
    if (!open) return
    const cur = parseEmojiAvatar(value)
    setBg(cur?.bg ?? DEFAULT_BG)
    setEmoji(cur?.emoji ?? LOGO_CATEGORIES[0].emojis[0])
    setCat(LOGO_CATEGORIES.find((c) => cur && c.emojis.includes(cur.emoji))?.key ?? LOGO_CATEGORIES[0].key)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  // couleur et catégorie choisies visibles dans leur rangée
  useEffect(() => {
    if (!open) return
    requestAnimationFrame(() => {
      bgs.current?.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' })
      cats.current?.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' })
    })
  }, [open])

  const url = emojiAvatar(emoji, bg)
  const emojis = LOGO_CATEGORIES.find((c) => c.key === cat)?.emojis ?? []

  return (
    <Sheet open={open} onClose={onClose} title="Choisir un logo" tall>
      <div className="logo-preview">
        <Avatar name="" url={url} size={84} group={group} />
      </div>

      <div className="sheet-section">Fond</div>
      <div className="logo-bg-row" ref={bgs} data-no-swipe>
        {AVATAR_BGS.map((c) => (
          <button key={c} className={`accent-dot${bg === c ? ' on' : ''}`} style={{ background: c }} aria-label={`Fond ${c}`} aria-pressed={bg === c}
            onClick={() => setBg(c)}>{bg === c && <IconCheck size={18} />}</button>
        ))}
      </div>

      <div className="sheet-section">Logo</div>
      <div className="logo-cats" ref={cats} data-no-swipe>
        {LOGO_CATEGORIES.map((c) => (
          <button key={c.key} className={`chip quick${cat === c.key ? ' on' : ''}`} onClick={() => setCat(c.key)}>{c.label}</button>
        ))}
      </div>
      <div className="logo-pick-grid">
        {emojis.map((e) => (
          <button key={e} className={`logo-pick${e === emoji ? ' on' : ''}`} style={{ background: e === emoji ? bg : undefined }}
            onClick={() => setEmoji(e)} aria-label={e} aria-pressed={e === emoji}>{e}</button>
        ))}
      </div>

      <SheetAction onClick={() => onPick(url)}>Choisir ce logo</SheetAction>
    </Sheet>
  )
}
