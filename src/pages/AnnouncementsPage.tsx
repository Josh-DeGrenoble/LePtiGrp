import { Fragment, useEffect, useRef } from 'react'
import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { AppLogo } from '../components/AppLogo'
import { AnnouncementCard } from '../components/AnnouncementCard'
import { EmptyState } from '../components/EmptyState'
import { IconMegaphone, IconShield } from '../components/Icons'
import { markAnnouncementsRead } from '../lib/announcements'
import { useAnnouncements } from '../lib/useAnnouncements'
import { updateBadge } from '../lib/myConversations'
import { clearNotifs, onBackOnScreen, onScreen } from '../lib/push'

const dayOf = (iso: string) => {
  const d = new Date(iso), now = new Date()
  if (d.toDateString() === now.toDateString()) return 'Aujourd\'hui'
  const day = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() && { year: 'numeric' }) })
  return day[0].toUpperCase() + day.slice(1)
}

/** Conv officielle « LePtiGrp » : les annonces des admins, en lecture seule */
export default function AnnouncementsPage() {
  const { list, loaded } = useAnnouncements()
  const end = useRef<HTMLDivElement>(null)
  const unread = list.some((a) => !a.read_at)
  useEffect(() => {
    if (!unread) return
    const read = () => { clearNotifs('/annonces'); markAnnouncementsRead().then(() => updateBadge()) }
    if (onScreen()) read()
    return onBackOnScreen(read)
  }, [unread])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [list.length])
  return (
    <Screen className="chat-screen" header={<>
      <BackButton to="/" />
      <div className="chat-title">
        <AppLogo size={38} className="official-logo" />
        <span className="chat-title-text"><span>LePtiGrp</span><small className="official-sub"><IconShield size={12} /> Annonces officielles</small></span>
      </div>
      <span className="icon-btn" />
    </>} footer={<div className="composer-locked">🔒 Seul l'admin peut écrire ici</div>}>
      {loaded && list.length === 0 && <EmptyState icon={<IconMegaphone size={36} />} title="Aucune annonce" text="Les nouvelles de l'appli arriveront ici." />}
      <div className="ann-list">
        {list.map((a, i) => <Fragment key={a.id}>
          {(i === 0 || dayOf(list[i - 1].created_at) !== dayOf(a.created_at)) && <div className="day-sep"><span>{dayOf(a.created_at)}</span></div>}
          <AnnouncementCard a={a} />
        </Fragment>)}
        <div ref={end} />
      </div>
    </Screen>
  )
}
