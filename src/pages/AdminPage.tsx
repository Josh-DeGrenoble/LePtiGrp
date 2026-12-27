import { Screen } from '../components/Layout'
import { BackButton } from '../components/BackButton'
import { AdminUsage } from '../components/AdminUsage'
import { AdminStats } from '../components/AdminStats'
import { AdminCircles } from '../components/Circles'
import { AdminBeers, AdminFeedback } from '../components/Feedback'
import { AdminCrashes } from '../components/AdminCrashes'
import { AdminComponents } from '../components/AdminComponents'
import { AdminPushHistory } from '../components/PushHistory'
import { AdminCleanup } from '../components/AdminCleanup'
import { AdminAnnouncements } from '../components/AdminAnnouncements'
import { useIsAdmin } from '../lib/admin'

/** Espace admin de l'appli (icône en haut à droite des Paramètres, visible seulement par les admins) */
export default function AdminPage() {
  const admin = useIsAdmin()
  return (
    <Screen header={<><BackButton to="/settings" /><h1>Admin</h1><span className="icon-btn" /></>}>
      <div className="settings-page">
        <BuildInfo />
        {!admin && <p className="empty">Réservé aux admins de l'appli.</p>}
        {admin && <AdminAnnouncements />}
        {admin && <AdminStats />}
        {admin && <AdminCrashes />}
        {admin && <AdminPushHistory />}
        <AdminUsage />
        {admin && <AdminCleanup />}
        <AdminCircles />
        <AdminBeers />
        <AdminFeedback />
        {admin && <AdminComponents />}
      </div>
    </Screen>
  )
}

/** Version installée : dernière PR mergée (ou branche de preview), commit et date du build */
function BuildInfo() {
  const b = __BUILD__
  const repo = 'https://github.com/Josh-DeGrenoble/LePtiGrp'
  const when = new Date(b.at).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const title = b.pr ? `PR #${b.pr}` : b.env === 'production' ? 'Production' : b.env === 'preview' ? `Preview · ${b.branch}` : `Local · ${b.branch}`
  return (
    <a className="card build-info" href={b.pr ? `${repo}/pull/${b.pr}` : `${repo}/commit/${b.sha}`} target="_blank" rel="noopener noreferrer">
      <span className="muted small">Version installée</span>
      <b>{title}</b>
      <span className="muted small">{b.message.replace(/\s*\(#\d+\)\s*$/, '')}</span>
      <span className="muted small">{b.sha} · build du {when}</span>
    </a>
  )
}
