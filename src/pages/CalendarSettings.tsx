import { useEffect, useState } from 'react'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { SGroup, SRow } from '../components/SettingsRow'
import { Avatar } from '../components/Avatar'
import { IconCheck, IconDownload, IconGift, IconUser, IconUserPlus, IconUsers } from '../components/Icons'
import { notify } from '../components/Dialog'
import { ACCENTS, appColor } from '../lib/accent'
import { useMe } from '../lib/auth'
import { useBirthdays } from '../lib/birthdays'
import { kindColor, setCalColor, useCalColors, type CalKind } from '../lib/calColors'
import { cachedConversations, fetchConversations } from '../lib/myConversations'
import { readCache } from '../lib/network'
import { exportCalendar } from '../lib/phoneCalendar'
import { isIos } from '../lib/push'
import { errMsg, supabase, type CalEvent, type ConvSummary } from '../lib/supabase'

type Row = CalEvent & { event_replies?: { user_id: string; going: boolean }[] }

/** Calendrier > Réglages (roue en haut à droite) : couleurs des événements et export vers le calendrier du téléphone */
export default function CalendarSettings() {
  const [convs, setConvs] = useState<ConvSummary[]>(cachedConversations)
  useEffect(() => { fetchConversations().then((d) => { if (d) setConvs(d) }) }, [])
  const name = (c: ConvSummary) => c.name ?? 'Discussion'
  const sorted = [...convs].sort((a, b) => Number(b.is_group) - Number(a.is_group) || name(a).localeCompare(name(b), 'fr'))
  // une seule palette dépliée à la fois
  const [open, setOpen] = useState<string | null>(null)
  const line = (key: string, kind: CalKind, label: string, icon: React.ReactNode, sub?: string, conv?: string) =>
    <ColorLine key={key} kind={kind} conv={conv} label={label} icon={icon} sub={sub} open={open === key} onToggle={() => setOpen(open === key ? null : key)} />

  return (
    <Screen header={<><BackButton to="/calendar" /><h1>Réglages du calendrier</h1><span className="icon-btn" /></>}>
      <div className="settings-page">
        <ExportEvents />
        <SGroup title="Couleurs" note="Sur cet appareil. Le rouge reste réservé à « Je ne viens pas ».">
          {line('solo', 'solo', 'Perso', <IconUser size={20} />)}
          {line('conv', 'conv', 'Tous les groupes', <IconUsers />, 'Sauf ceux réglés plus bas')}
          {line('friends', 'friends', 'Avec des amis choisis', <IconUserPlus size={20} />, 'Événements hors conversation')}
          {line('birthday', 'birthday', 'Anniversaires', <IconGift />)}
        </SGroup>
        {sorted.length > 0 && <SGroup title="Par conversation">
          {sorted.map((c) => line(c.id, 'conv', name(c), <Avatar name={name(c)} url={c.avatar_url} size={28} />, undefined, c.id))}
        </SGroup>}
      </div>
    </Screen>
  )
}

/** Une ligne : la couleur actuelle ; toucher déplie les 14 couleurs de l'appli + « Automatique » */
function ColorLine({ kind, conv, label, sub, icon, open, onToggle }: {
  kind: CalKind; conv?: string; label: string; sub?: string; icon: React.ReactNode; open: boolean; onToggle: () => void
}) {
  const colors = useCalColors()
  const own = conv ? colors.convs?.[conv] : colors[kind]
  const pick = (c: string | null) => setCalColor(kind, c, conv)
  return <>
    <button className="srow" onClick={onToggle} aria-expanded={open}>
      <span className="srow-icon">{icon}</span>
      <span className="srow-text one-line"><span>{label}</span><small>{own ? 'Couleur choisie' : sub ?? (conv ? 'Comme tous les groupes' : 'Automatique')}</small></span>
      <span className="cal-swatch" style={{ background: kindColor(colors, kind, conv) }} />
    </button>
    {open && <div className="cal-colors-open">
      <div className="accent-chips">
        {ACCENTS.map((c) => (
          <button key={c} className={`accent-dot${own === c ? ' on' : ''}`} style={{ background: appColor(c) }} aria-label={`Couleur ${c}`} aria-pressed={own === c}
            onClick={() => pick(c)}>{own === c && <IconCheck size={18} />}</button>
        ))}
      </div>
      <button className={`pref-chip${own ? '' : ' on'}`} aria-pressed={!own} onClick={() => pick(null)}>{conv ? 'Comme tous les groupes' : 'Automatique'}</button>
    </div>}
  </>
}

/** Tous les événements dans un seul fichier .ics */
function ExportEvents() {
  const me = useMe()
  const birthdays = useBirthdays()
  const [events, setEvents] = useState<Row[]>(() => readCache<Row[]>('calendar', []))
  const [withBirthdays, setWithBirthdays] = useState(true)
  const [withRefused, setWithRefused] = useState(false)
  // chargés dès l'ouverture : le partage (iPhone) doit partir directement au toucher, sans attendre le réseau
  useEffect(() => {
    supabase.from('events').select('*, event_replies(user_id, going)').order('day').then(({ data }) => { if (data) setEvents(data as unknown as Row[]) })
  }, [])
  const refused = (e: Row) => !!e.event_replies?.some((r) => r.user_id === me && !r.going)
  const items = [
    ...events.filter((e) => withRefused || !refused(e)).map((e) => ({ e, link: `${location.origin}/calendar/${e.id}` })),
    ...(withBirthdays ? birthdays.map((e) => ({ e })) : []),
  ]
  const run = async () => {
    try {
      const r = await exportCalendar(items, isIos())
      if (r === 'downloaded') notify('Fichier téléchargé. Ouvre-le (notification ou dossier Téléchargements) avec ton appli calendrier pour tout ajouter.')
    } catch (e) { notify(errMsg(e)) }
  }
  return <SGroup title="Mon calendrier perso" note="Copie à un instant donné : les événements ajoutés ou modifiés ensuite demandent un nouvel export.">
    <SRow icon={<IconDownload />} label="Exporter tous les événements" sub={items.length ? `${items.length} événement${items.length > 1 ? 's' : ''}, passés compris` : 'Rien à exporter'}
      onClick={items.length ? run : undefined} />
    {birthdays.length > 0 && <label className="toggle-row">
      <span>Avec les anniversaires</span>
      <input type="checkbox" checked={withBirthdays} onChange={(e) => setWithBirthdays(e.target.checked)} /><span className="toggle" />
    </label>}
    {events.some(refused) && <label className="toggle-row">
      <span>Avec ceux où je ne viens pas</span>
      <input type="checkbox" checked={withRefused} onChange={(e) => setWithRefused(e.target.checked)} /><span className="toggle" />
    </label>}
  </SGroup>
}
