import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useBackClose } from '../lib/backClose'
import { errMsg } from '../lib/supabase'
import { cachedTools, loadTools, type ToolItem } from '../lib/tools'
import { GLASSES, getGlass, isWidgetLinked, linkWidget, setGlass, type Glass, type WidgetKind, type WidgetList } from '../lib/widget'
import { notify } from './Dialog'
import { IconCheck, IconClose, IconPlus } from './Icons'
import { SGroup, SRow } from './SettingsRow'
import { Sheet, SheetButton } from './Sheet'
import { ToolIcon } from './ToolIcon'
import { ZoomImage } from './ZoomImage'

const GLASS_LABEL = { theme: 'Plein', black: 'Noir', white: 'Blanc' }
// mêmes noms que dans la liste des widgets d'Android (android/app/src/main/res/values/strings.xml)
const WIDGETS: { kind: WidgetKind; size: string; name: string; sub: string }[] = [
  { kind: 'big', size: '4x3', name: 'Heure + météo + calendrier', sub: 'Tes événements semaine par semaine, et 3 boutons' },
  { kind: 'list', size: '4x3', name: 'Pense-bête', sub: "À cocher sans ouvrir l'appli" },
  { kind: 'day', size: '4x2', name: 'Météo + calendrier', sub: 'Et les événements du jour choisi' },
  { kind: 'meteo', size: '4x2', name: 'Météo détaillée', sub: 'Pluie, soleil, température et vent sur 2 semaines, dans tes villes favorites' },
  { kind: 'week', size: '4x1', name: 'Météo 7 jours', sub: 'Avec les jours où tu as quelque chose' },
]
/** Aperçus dessinés par l'appli Android elle-même (WidgetTest.apercus) */
const preview = (kind: WidgetKind, glass: Glass) =>
  `/widgets/${kind}-${glass !== 'theme' ? glass : document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'}.webp`

/** « Ajouter un widget » ouvre les aperçus et le choix du fond ; « Ajouter » = liaison du compte et fenêtre d'ajout d'Android dans le même geste.
 *  `pick` : numéro d'un widget pense-bête déjà posé, qui attend qu'on lui choisisse une liste. */
export function WidgetButtons({ more, fresh, pick: waiting }: { more?: boolean; fresh?: boolean; pick?: string }) {
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)
  const [url, setUrl] = useState('')
  const [glass, pick] = useState(getGlass)
  const [open, setOpen] = useState(false)
  const [zoom, setZoom] = useState<typeof WIDGETS[number] | null>(null)
  const [listFor, setListFor] = useState<'new' | 'waiting' | null>(waiting ? 'waiting' : null)
  const add = async (kind?: WidgetKind, list?: WidgetList) => {
    if (busy) return
    setBusy(true)
    try { const u = await linkWidget(kind, fresh, list); setUrl(u); location.href = u } catch (e) { notify(errMsg(e)) }
    setBusy(false)
  }
  const start = (kind: WidgetKind) => { setZoom(null); setOpen(false); if (kind === 'list') setListFor('new'); else add(kind) }
  // déjà relié : le nouveau fond part tout de suite vers les widgets posés
  const choose = (g: Glass) => { pick(g); setGlass(g); if (isWidgetLinked() && !fresh) add() }
  return (
    <>
      <SGroup title="Widgets" note={url && <a href={url}>Rien ne s'est passé ? Touche ici</a>}>
        <SRow icon={<IconPlus size={22} />} label="Ajouter un widget" sub="Aperçus et choix du fond" onClick={() => setOpen(true)} />
        {more && <SRow icon={<IconCheck />} label="Mettre à jour ou délier" sub="Ville, thème ou couleur changés" onClick={() => nav('/widget', { state: { from: '/settings' } })} />}
      </SGroup>
      <Sheet open={open} onClose={() => setOpen(false)} title="Ajouter un widget" tall>
        <div className="sheet-section">Fond de tous les widgets</div>
        <div className="ts-chips widget-glass">
          {GLASSES.map((g) => <button key={g} className={`pref-chip${glass === g ? ' on' : ''}`} aria-pressed={glass === g} disabled={busy} onClick={() => choose(g)}>{GLASS_LABEL[g]}</button>)}
        </div>
        {WIDGETS.map((w) => <div key={w.kind} className="widget-row">
          <button className="widget-thumb" onClick={() => setZoom(w)} aria-label={`Agrandir l'aperçu : ${w.name}`}><img src={preview(w.kind, glass)} alt="" /></button>
          <div className="widget-info">
            <b>{w.size} {w.name}</b><small className="muted">{w.sub}</small>
            <button className="btn small with-icon" disabled={busy} onClick={() => start(w.kind)}><IconPlus size={16} /> Ajouter</button>
          </div>
        </div>)}
      </Sheet>
      {zoom && <PreviewViewer title={`${zoom.size} ${zoom.name}`} src={preview(zoom.kind, glass)} onClose={() => setZoom(null)} onAdd={() => start(zoom.kind)} />}
      {listFor && <ListPicker onClose={() => setListFor(null)}
        onPick={(id) => { setListFor(null); if (listFor === 'waiting') add(undefined, { id, widget: waiting }); else add('list', { id }) }} />}
    </>
  )
}

/** Aperçu en grand, sur un fond d'écran (zoom à deux doigts) */
function PreviewViewer({ title, src, onClose, onAdd }: { title: string; src: string; onClose: () => void; onAdd: () => void }) {
  useBackClose(true, onClose)
  return <div className="avatar-viewer widget-viewer" role="dialog" aria-label={title}>
    <div className="avatar-viewer-bar">
      <button className="icon-btn" onClick={onClose} aria-label="Fermer"><IconClose size={22} /></button>
      <span>{title}</span><span className="icon-btn" />
    </div>
    <div className="avatar-viewer-photo"><ZoomImage src={src} alt={title} /></div>
    <button className="btn primary wide" onClick={onAdd}>Ajouter à l'écran d'accueil</button>
  </div>
}

/** Quel pense-bête mettre dans le widget */
function ListPicker({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const nav = useNavigate()
  const [lists, setLists] = useState<ToolItem[]>(() => cachedTools('notes'))
  const [loaded, setLoaded] = useState(false)
  useEffect(() => { loadTools('notes').then(setLists).catch(() => { /* ceux du téléphone */ }).finally(() => setLoaded(true)) }, [])
  return <Sheet open onClose={onClose} title="Quel pense-bête ?">
    {loaded && !lists.length && <p className="muted small center">Aucun pense-bête pour l'instant.</p>}
    <div className="list-card widget-lists">
      {lists.map((l) => <button key={l.id} className="settings-row" onClick={() => onPick(l.id)}>
        <ToolIcon kind="notes" /><span><b>{l.title}</b>{l.summary && <small className="muted">{l.summary}</small>}</span>
      </button>)}
    </div>
    <SheetButton onClick={() => nav('/notes/new')}>Créer un pense-bête</SheetButton>
  </Sheet>
}
