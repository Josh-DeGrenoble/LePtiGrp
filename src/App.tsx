import { Splash } from './components/AppLogo'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { isConfigured } from './lib/supabase'
import Login from './pages/Login'
import Conversations from './pages/Conversations'
import { DialogHost } from './components/Dialog'
import { NotifPrompt } from './components/NotifPrompt'
import { useTrackHistory, navDirection } from './components/BackButton'
import { lazy, Suspense, useEffect, useState } from 'react'
import { startOutbox } from './lib/network'
import { clearNotifs, onBackOnScreen, onScreen, syncPush } from './lib/push'
import { startReminders } from './lib/reminders'
import Chat from './pages/Chat'
import { ErrorBoundary } from './components/ErrorBoundary'
import { rememberFriendCode, addPendingFriend, rememberCircle, joinPendingCircle } from './lib/friends'
import { initE2EE, useE2EE } from './lib/e2ee'
import E2EESetup, { hasPassword, E2EEInfo, infoSeen } from './pages/E2EESetup'
import ResetPassword from './pages/ResetPassword'


// Pages chargées à la demande : l'ouverture n'attend que la liste des conversations et le chat.
// Elles sont ensuite préchargées en arrière-plan, pour que la navigation reste instantanée.
const pages = {
  Friends: () => import('./pages/Friends'),
  AddFriend: () => import('./pages/AddFriend'),
  CirclesPage: () => import('./pages/CirclesPage'),
  NewGroup: () => import('./pages/NewGroup'),
  Settings: () => import('./pages/Settings'),
  GroupSettings: () => import('./pages/GroupSettings'),
  MediaGallery: () => import('./pages/MediaGallery'),
  NoteList: () => import('./pages/NoteList'),
  ToolIndex: () => import('./pages/ToolIndex'),
  NewTool: () => import('./pages/NewTool'),
  NewPoll: () => import('./pages/NewPoll'),
  LedgerPage: () => import('./pages/LedgerPage'),
  PollPage: () => import('./pages/PollPage'),
  CalendarPage: () => import('./pages/CalendarPage'),
  CalendarSettings: () => import('./pages/CalendarSettings'),
  AdminPage: () => import('./pages/AdminPage'),
  AnnouncementsPage: () => import('./pages/AnnouncementsPage'),
  NewAnnouncement: () => import('./pages/NewAnnouncement'),
  EventPage: () => import('./pages/EventPage'),
  SantaPage: () => import('./pages/SantaPage'),
  Confirmed: () => import('./pages/Confirmed'),
  Privacy: () => import('./pages/Privacy'),
  JoinCircle: () => import('./pages/JoinCircle'),
  WeatherPage: () => import('./pages/WeatherPage'),
  WeatherSettingsPage: () => import('./pages/WeatherSettingsPage'),
  WidgetPage: () => import('./pages/WidgetPage'),
}
const Friends = lazy(pages.Friends)
const AddFriend = lazy(pages.AddFriend)
const CirclesPage = lazy(pages.CirclesPage)
const NewGroup = lazy(pages.NewGroup)
const Settings = lazy(pages.Settings)
const GroupSettings = lazy(pages.GroupSettings)
const MediaGallery = lazy(pages.MediaGallery)
const NoteList = lazy(pages.NoteList)
const ToolIndex = lazy(pages.ToolIndex)
const NewTool = lazy(pages.NewTool)
const NewPoll = lazy(pages.NewPoll)
const LedgerPage = lazy(pages.LedgerPage)
const PollPage = lazy(pages.PollPage)
const CalendarPage = lazy(pages.CalendarPage)
const CalendarSettings = lazy(pages.CalendarSettings)
const AdminPage = lazy(pages.AdminPage)
const AnnouncementsPage = lazy(pages.AnnouncementsPage)
const NewAnnouncement = lazy(pages.NewAnnouncement)
const EventPage = lazy(pages.EventPage)
const SantaPage = lazy(pages.SantaPage)
const Confirmed = lazy(pages.Confirmed)
const Privacy = lazy(pages.Privacy)
const JoinCircle = lazy(pages.JoinCircle)
const WeatherPage = lazy(pages.WeatherPage)
const WeatherSettingsPage = lazy(pages.WeatherSettingsPage)
const WidgetPage = lazy(pages.WidgetPage)
export function preloadPages() {
  const run = () => Object.values(pages).forEach((load) => load().catch(() => {}))
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 3000 }); else setTimeout(run, 1500)
}

function Routed() {
  const { session, loading, recovery, endRecovery } = useAuth()
  useTrackHistory()
  const { pathname } = useLocation()
  const nav = useNavigate()
  // notif touchée alors que l'appli est déjà ouverte : le service worker demande la page, on y va sans recharger
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMsg = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null
      if (d?.type === 'open' && d.url && d.url !== location.pathname) nav(d.url)
    }
    navigator.serviceWorker.addEventListener('message', onMsg)
    return () => navigator.serviceWorker.removeEventListener('message', onMsg)
  }, [nav])
  // page ouverte (conv, outil, événement…) : ses notifs n'ont plus lieu d'être, même si on y est arrivé sans les toucher
  useEffect(() => {
    if (pathname === '/') return
    const clear = () => clearNotifs(pathname)
    if (onScreen()) clear()
    return onBackOnScreen(clear)
  }, [pathname])
  const uid = session?.user.id
  const { state: e2ee, checked } = useE2EE()
  const [infoDone, setInfoDone] = useState(false)
  useEffect(() => { if (uid) initE2EE(uid) }, [uid])
  // lien de réinitialisation expiré ou déjà utilisé : pas de session, on oublie la demande
  useEffect(() => { if (!loading && !session && recovery) endRecovery() }, [loading, session, recovery, endRecovery])
  useEffect(() => { if (uid && e2ee === 'ready') preloadPages() }, [uid, e2ee])
  // envois seulement une fois la clé locale confirmée par le serveur (l'affichage, lui, n'attend pas)
  useEffect(() => { if (uid && e2ee === 'ready' && checked) { startOutbox(); syncPush(); startReminders(); addPendingFriend(); joinPendingCircle() } }, [uid, e2ee, checked])
  // lien d'ami ouvert sans être connecté : on garde le code, l'ami est ajouté à la 1re connexion (après l'inscription)
  if (!session && /^\/add\/\d{5}$/.test(pathname)) rememberFriendCode(pathname.slice(5))
  if (!session && /^\/cercle\/[0-9a-f]{18}$/.test(pathname)) rememberCircle(pathname.slice(8))
  // lien de confirmation du mail : page simple, sans l'appli
  if (pathname === '/confirmed') return <Suspense fallback={null}><Confirmed /></Suspense>
  if (pathname === '/confidentialite') return <Suspense fallback={null}><Privacy /></Suspense>
  if (loading) return <Splash />
  if (!session) return <Login />
  // lien « mot de passe oublié » : nouveau mot de passe d'abord (avant le déverrouillage des clés)
  if (recovery) return <ResetPassword uid={session.user.id} />
  if (e2ee !== 'ready') return <E2EESetup state={e2ee} uid={session.user.id} email={session.user.email ?? ''} hasPassword={hasPassword(session.user)} />
  if (!infoDone && !infoSeen(session.user.id, session.user.user_metadata)) return <E2EEInfo uid={session.user.id} onDone={() => setInfoDone(true)} />
  return (<>
    <div key={pathname} className={`page page-${navDirection}`}>
    <ErrorBoundary>
    <Suspense fallback={null}>
    <Routes>
      <Route path="/" element={<Conversations />} />
      <Route path="/friends" element={<Friends />} />
      <Route path="/add/:code" element={<AddFriend />} />
      <Route path="/cercle/:token" element={<JoinCircle />} />
      <Route path="/cercles" element={<CirclesPage />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="/new" element={<NewGroup />} />
      <Route path="/c/:id" element={<Chat />} />
      <Route path="/c/:id/settings" element={<GroupSettings />} />
      <Route path="/c/:id/media" element={<MediaGallery />} />
      <Route path="/notes" element={<ToolIndex key="notes" kind="notes" />} />
      <Route path="/notes/new" element={<NewTool key="notes" kind="notes" />} />
      <Route path="/notes/:id" element={<NoteList />} />
      <Route path="/accounts" element={<ToolIndex key="accounts" kind="accounts" />} />
      <Route path="/accounts/new" element={<NewTool key="accounts" kind="accounts" />} />
      <Route path="/accounts/:id" element={<LedgerPage />} />
      <Route path="/polls" element={<ToolIndex key="polls" kind="polls" />} />
      <Route path="/polls/new" element={<NewPoll />} />
      <Route path="/polls/:id" element={<PollPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="/admin/annonce" element={<NewAnnouncement />} />
      <Route path="/annonces" element={<AnnouncementsPage />} />
      <Route path="/tableau" element={<Navigate to="/" replace />} />
      <Route path="/calendar" element={<CalendarPage />} />
      <Route path="/meteo" element={<WeatherPage />} />
      <Route path="/meteo/reglages" element={<WeatherSettingsPage />} />
      <Route path="/meteo/:day" element={<WeatherPage />} />
      <Route path="/widget" element={<WidgetPage />} />
      <Route path="/calendar/new" element={<CalendarPage />} />
      <Route path="/calendar/settings" element={<CalendarSettings />} />
      <Route path="/calendar/:id" element={<EventPage />} />
      <Route path="/santa" element={<ToolIndex key="santa" kind="santa" />} />
      <Route path="/santa/new" element={<NewTool key="santa" kind="santa" />} />
      <Route path="/santa/:id" element={<SantaPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
    </ErrorBoundary>
    </div>
    <NotifPrompt />
  </>)
}

export default function App() {
  if (!isConfigured) return <div className="splash small">Configuration Supabase manquante (fichier .env).</div>
  return (
    <AuthProvider>
      <BrowserRouter><Routed /></BrowserRouter>
      <DialogHost />
    </AuthProvider>
  )
}
