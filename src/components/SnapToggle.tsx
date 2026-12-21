/** Envoi d'une photo / vidéo : normal (visible tout de suite) ou caché (façon Snap : à ouvrir, puis visible dans le chat) */
export function SnapToggle({ snap, onChange, dark, disabled }: { snap: boolean; onChange: (v: boolean) => void; dark?: boolean; disabled?: boolean }) {
  return (
    <div className={`snap-toggle${dark ? ' dark' : ''}`} role="radiogroup" aria-label="Mode d'envoi">
      <button type="button" role="radio" aria-checked={!snap} className={!snap ? 'on' : ''} disabled={disabled} onClick={() => onChange(false)}>Normal</button>
      <button type="button" role="radio" aria-checked={snap} className={snap ? 'on' : ''} disabled={disabled} onClick={() => onChange(true)}>👻 Caché</button>
      <span className="snap-toggle-hint">{snap ? 'À ouvrir avec le bouton photo, puis visible dans le chat' : 'Visible tout de suite dans le chat'}</span>
    </div>
  )
}

/** Option d'envoi « Qualité d'origine » (décochée par défaut) : sinon photos et vidéos compressées façon WhatsApp */
export function HdToggle({ hd, onChange, dark, disabled }: { hd: boolean; onChange: (v: boolean) => void; dark?: boolean; disabled?: boolean }) {
  return (
    <label className={`hd-toggle${dark ? ' dark' : ''}`}>
      <input type="checkbox" checked={hd} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>Qualité d'origine <small>{hd ? '(plus lourd, prend plus de place)' : '(sinon compressée, comme WhatsApp)'}</small></span>
    </label>
  )
}
