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
