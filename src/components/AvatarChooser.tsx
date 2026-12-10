import { useEffect, useRef, useState, type ReactNode } from 'react'
import { errMsg } from '../lib/supabase'
import { useMe } from '../lib/auth'
import { AVATAR_BGS, DEFAULT_BG, LOGO_CATEGORIES, emojiAvatar, parseEmojiAvatar, uploadAvatar } from '../lib/avatars'
import { Avatar } from './Avatar'
import { ImageCropper } from './ImageCropper'
import { AvatarViewer } from './AvatarViewer'
import { IconCheck } from './Icons'
import { notify } from './Dialog'

/**
 * Choix d'une image : photo de la galerie (recadrée), initiales, ou logo = 1. couleur de fond puis 2. logo par catégorie.
 * Toucher un logo l'enregistre avec le fond choisi. Sert au profil et aux groupes.
 */
export function AvatarChooser({ name, value, group, onChange, children }: {
  name: string; value: string | null; group?: boolean; onChange: (url: string | null) => void | Promise<void>; children?: ReactNode
}) {
  const [view, setView] = useState(false)
  const me = useMe()
  const current = parseEmojiAvatar(value)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [bg, setBg] = useState(current?.bg ?? DEFAULT_BG)
  const [cat, setCat] = useState(() => LOGO_CATEGORIES.find((c) => current && c.emojis.includes(current.emoji))?.key ?? LOGO_CATEGORIES[0].key)
  const input = useRef<HTMLInputElement>(null)
  const cats = useRef<HTMLDivElement>(null)
  // catégorie du logo actuel visible dans la rangée de puces
  useEffect(() => { cats.current?.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }, [])

  const upload = async (blob: Blob) => {
    setBusy(true)
    try { await onChange(await uploadAvatar(me, blob)); setFile(null) }
    catch (e) { notify(`Envoi impossible : ${errMsg(e)}`) }
    finally { setBusy(false) }
  }

  if (file) return busy ? <p className="center muted">Envoi…</p> : <ImageCropper file={file} onCancel={() => setFile(null)} onDone={upload} />

  // logo actuel avec la nouvelle couleur : aperçu + bouton pour appliquer
  const recolor = current && current.bg.toLowerCase() !== bg.toLowerCase() ? emojiAvatar(current.emoji, bg) : null
  const emojis = LOGO_CATEGORIES.find((c) => c.key === cat)?.emojis ?? []

  return <>
    {view && <AvatarViewer name={name} url={recolor ?? value} group={group} onClose={() => setView(false)} />}
    <div className="profile-head">
      <button className="avatar-zoom" style={group ? { borderRadius: 26 } : undefined} onClick={() => setView(true)} aria-label="Voir en grand">
        <Avatar name={name} url={recolor ?? value} size={88} group={group} />
      </button>
      <div className="avatar-actions">
        {recolor
          ? <button className="btn primary" onClick={() => onChange(recolor)}>Appliquer ce fond</button>
          : <button className="btn" onClick={() => input.current?.click()}>Choisir une photo</button>}
        {value && !recolor && <button className="btn" onClick={() => onChange(null)}>Initiales</button>}
      </div>
      <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = '' }} />
    </div>
    {children}

    <div className="sheet-section">1. Couleur du fond</div>
    <div className="accent-chips logo-bgs">
      {AVATAR_BGS.map((c) => (
        <button key={c} className={`accent-dot${bg === c ? ' on' : ''}`} style={{ background: c }} aria-label={`Fond ${c}`} aria-pressed={bg === c}
          onClick={() => setBg(c)}>{bg === c && <IconCheck size={18} />}</button>
      ))}
    </div>

    <div className="sheet-section">2. Logo</div>
    <div className="logo-cats" ref={cats}>
      {LOGO_CATEGORIES.map((c) => (
        <button key={c.key} className={`chip quick${cat === c.key ? ' on' : ''}`} onClick={() => setCat(c.key)}>{c.label}</button>
      ))}
    </div>
    <div className="preset-grid logo-grid">
      {emojis.map((e) => {
        const url = emojiAvatar(e, bg)
        return (
          <button key={e} className={`preset${group ? ' sq' : ''}${value === url ? ' on' : ''}`} onClick={() => onChange(url)} aria-label={e}>
            <Avatar name="" url={url} size={48} group={group} />
          </button>
        )
      })}
    </div>
  </>
}
