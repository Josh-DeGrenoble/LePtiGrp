import { useState } from 'react'
import { Sheet, SheetAction, Toggle } from './Sheet'
import { SGroup, SRow } from './SettingsRow'
import { EmptyState } from './EmptyState'
import { ask, notify } from './Dialog'
import { IconBell, IconChat, IconStar } from './Icons'
import { TAG_COLORS } from '../lib/friends'
import { TagChip } from './TagChip'
import { textOn, contrast, ACCENTS, appColor } from '../lib/accent'

/**
 * /admin > Composants : les briques communes de l'appli et leurs règles, pour garder une interface cohérente.
 * À compléter quand un nouveau composant commun apparaît.
 */
export function AdminComponents() {
  const [sheet, setSheet] = useState<null | 'info' | 'form'>(null)
  const [on, setOn] = useState(true)
  const [name, setName] = useState('')
  return (
    <details className="settings-adv">
      <summary className="settings-block">Composants de l'appli</summary>
      <div className="kit">
        <SGroup title="Règles" note="Ces règles valent pour tout nouvel écran.">
          <ul className="kit-rules">
            <li>Pop-up = <code>&lt;Sheet&gt;</code> ; avec des champs : <code>&lt;Sheet form autoFocus&gt;</code> (accrochée en haut, le clavier ne fait rien bouger). Sinon, <code>useBackClose</code> pour le bouton retour.</li>
            <li>Couleur principale : toujours <code>var(--primary)</code> et <code>var(--primary-text)</code>, jamais de couleur en dur.</li>
            <li>Carte d'un bloc : bande gauche de 3 px en dégradé, classe <code>.fade-bar</code> (+ <code>--bar</code> pour la couleur).</li>
            <li>Plusieurs blocs ou catégories : couleurs de <code>palette()</code> dans l'ordre (<code>--cat-1</code> à <code>--cat-3</code> en CSS). Rouge = « Je ne viens pas ». Événement du calendrier : <code>eventColor()</code> (réglable).</li>
            <li>Écran vide : <code>&lt;EmptyState&gt;</code>. Chargement : squelettes <code>.sk</code>.</li>
            <li>Confirmation : <code>ask()</code> / message : <code>notify()</code>, jamais alert() ni confirm().</li>
            <li>Élément cliquable : un <code>&lt;button&gt;</code> (lisible au clavier et par TalkBack), avec <code>aria-label</code> s'il n'a qu'une icône.</li>
            <li>Texte : 12 px minimum ; erreurs en phrases simples (<code>errMsg</code>).</li>
          </ul>
        </SGroup>

        <SGroup title="Boutons">
          <div className="kit-row">
            <button className="btn primary">Principal</button>
            <button className="btn">Secondaire</button>
            <button className="btn" disabled>Désactivé</button>
          </div>
        </SGroup>

        <SGroup title="Lignes de réglages">
          <SRow icon={<IconBell size={18} />} label="Ligne cliquable" sub="Avec sous-titre" onClick={() => notify('Ligne touchée')} />
          <Toggle label="Interrupteur" checked={on} onChange={setOn} />
        </SGroup>

        <SGroup title="Pop-ups">
          <div className="kit-row">
            <button className="btn" onClick={() => setSheet('info')}>Sheet</button>
            <button className="btn" onClick={() => setSheet('form')}>Sheet form</button>
            <button className="btn" onClick={() => ask('Supprimer ceci ?').then((ok) => notify(ok ? 'Confirmé' : 'Annulé'))}>ask()</button>
          </div>
        </SGroup>

        <SGroup title="Bloc avec bande dégradée">
          <div className="kit-bar fade-bar"><b>Titre du bloc</b><small className="muted">La bande prend la couleur de --bar.</small></div>
        </SGroup>

        <SGroup title="Cercles d'amis">
          <div className="kit-row">{TAG_COLORS.map((c, i) => <TagChip key={c} tag={{ id: c, name: `Cercle ${i + 1}`, color: c }} filled={i % 2 === 0} />)}</div>
        </SGroup>

        <SGroup title="Couleurs d'appli : texte lisible" note="Contraste du texte sur la couleur (4,5 minimum pour du texte normal).">
          <div className="kit-row">{ACCENTS.map((a) => { const c = appColor(a), t = textOn(c); return (
            <span key={a} className="kit-swatch" style={{ background: c, color: t }}>Aa {contrast(c, t).toFixed(1)}</span>) })}</div>
        </SGroup>

        <SGroup title="Écran vide et chargement">
          <EmptyState icon={<IconChat size={34} />} title="Rien pour l'instant" text="Texte d'aide." action={<button className="btn primary"><IconStar size={16} /> Action</button>} />
          <div className="kit-sk"><span className="sk" /><span className="sk" /></div>
        </SGroup>
      </div>

      <Sheet open={sheet === 'info'} onClose={() => setSheet(null)} title="Sheet">
        <p>Monte du bas ; se ferme en touchant à côté, en balayant, ou avec le bouton retour du téléphone.</p>
        <SheetAction onClick={() => setSheet(null)}>Compris</SheetAction>
      </Sheet>
      <Sheet form autoFocus open={sheet === 'form'} onClose={() => setSheet(null)} title="Sheet form">
        <input placeholder="Un champ" value={name} onChange={(e) => setName(e.target.value)} />
        <SheetAction onClick={() => setSheet(null)} disabled={!name.trim()}>Enregistrer</SheetAction>
      </Sheet>
    </details>
  )
}
