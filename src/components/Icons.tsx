type P = { size?: number; filled?: boolean; className?: string }
const svg = (size: number, children: React.ReactNode, className?: string) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
    strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>{children}</svg>
)
export const IconGear = ({ size = 24 }: P) => svg(size, <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></>)
export const IconUser = ({ size = 24 }: P) => svg(size, <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>)
export const IconUserMinus = ({ size = 22 }: P) => svg(size, <><circle cx="10" cy="8" r="4" /><path d="M2 21c0-4 4-6 8-6s8 2 8 6" /><path d="M17 11h6" /></>)
export const IconBack = ({ size = 26 }: P) => svg(size, <path d="M15 18l-6-6 6-6" />)
export const IconDown = ({ size = 24 }: P) => svg(size, <path d="M6 9l6 6 6-6" />)
export const IconPlus = ({ size = 28 }: P) => svg(size, <><path d="M12 5v14" /><path d="M5 12h14" /></>)
export const IconSend = ({ size = 22 }: P) => svg(size, <><path d="M22 2L11 13" /><path d="M22 2l-7 20-4-9-9-4z" /></>)
export const IconMail = ({ size = 28 }: P) => svg(size, <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="M2 6l10 7 10-7" /></>)
export const IconMoney = ({ size = 28 }: P) => svg(size, <><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 12h.01M18 12h.01" /></>)
export const IconCart = ({ size = 28 }: P) => svg(size, <><circle cx="9" cy="20" r="1.5" /><circle cx="18" cy="20" r="1.5" /><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 2-1.6L22 7H6" /></>)
export const IconPin = ({ size = 22, filled }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
    <path d="M4 3h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-7l-4 4v-4H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinejoin="round" />
    <path d="M12 7v4M12 13.5v.5" stroke={filled ? 'var(--bg)' : 'currentColor'} strokeWidth={2.2} strokeLinecap="round" />
  </svg>
)
export const IconStar = ({ size = 20, filled }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
    <path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"
      fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />
  </svg>
)
export const IconImages = ({ size = 30 }: P) => svg(size, <><rect x="6" y="2" width="16" height="14" rx="1" /><path d="M2 6v16h16" /><path d="M6 13l4-4 3 3 3-4 6 6" /></>)
export const IconTag = ({ size = 22 }: P) => svg(size, <><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z" /><circle cx="7" cy="7" r="1.5" /></>)
export const IconLeave = ({ size = 22 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="12" r="10" fill="currentColor" /><path d="M7 12h10" stroke="var(--bg)" strokeWidth={2.5} strokeLinecap="round" /></svg>
)
export const IconShare = ({ size = 20 }: P) => svg(size, <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></>)
export const IconPencil = ({ size = 16 }: P) => svg(size, <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>)
export const IconSearch = ({ size = 18 }: P) => svg(size, <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>)
export const IconUserPlus = ({ size = 18 }: P) => svg(size, <><circle cx="10" cy="8" r="4" /><path d="M2 21c0-4 4-6 8-6s8 2 8 6" /><path d="M19 8v6M16 11h6" /></>)
export const IconClose = ({ size = 18 }: P) => svg(size, <><path d="M18 6L6 18M6 6l12 12" /></>)
export const IconList = ({ size = 22 }: P) => svg(size, <><path d="M9 6h12M9 12h12M9 18h12" /><path d="M3.5 6l1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2" /></>)
export const IconPoll = ({ size = 22 }: P) => svg(size, <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>)
export const IconBell = ({ size = 22 }: P) => svg(size, <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></>)
export const IconTrash = ({ size = 20 }: P) => svg(size, <><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></>)
export const IconCoffee = ({ size = 22 }: P) => svg(size, <><path d="M17 8h1a4 4 0 0 1 0 8h-1" /><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z" /><path d="M6 2v3M10 2v3M14 2v3" /></>)
export const IconBug = ({ size = 22 }: P) => svg(size, <><rect x="8" y="6" width="8" height="14" rx="4" /><path d="M19 7l-3 2M5 7l3 2M19 19l-3-2M5 19l3-2M20 13h-4M4 13h4M10 4l1 2M14 4l-1 2" /></>)
export const IconBulb = ({ size = 22 }: P) => svg(size, <><path d="M9 18h6M10 22h4" /><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" /></>)
export const IconNext = ({ size = 18 }: P) => svg(size, <path d="M9 18l6-6-6-6" />)
export const IconLock = ({ size = 18 }: P) => svg(size, <><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>)
export const IconShield = ({ size = 18 }: P) => svg(size, <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" /></>)
export const IconCrown = ({ size = 18 }: P) => svg(size, <><path d="M3 7l4.5 4L12 4l4.5 7L21 7l-2 12H5z" /><path d="M5 19h14" /></>)
export const IconPhone = ({ size = 18 }: P) => svg(size, <><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M11 18h2" /></>)
export const IconClip = ({ size = 14 }: P) => svg(size, <path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />)
export const IconLink = ({ size = 18 }: P) => svg(size, <><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>)
export const IconInbox = ({ size = 18 }: P) => svg(size, <><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z" /></>)
export const IconLogout = ({ size = 18 }: P) => svg(size, <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5M21 12H9" /></>)
export const IconFilter = ({ size = 22, filled }: P) => svg(size, <path d="M3 4h18l-7 8.5V19l-4 2v-8.5z" fill={filled ? 'currentColor' : 'none'} />)
export const IconCopy = ({ size = 20 }: P) => svg(size, <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></>)
export const IconSmilePlus = ({ size = 22 }: P) => svg(size, <><path d="M20.9 13A9 9 0 1 1 11 3.1" /><path d="M8 14s1.5 2 4 2 4-2 4-2" /><path d="M9 9h.01M15 9h.01M16 5h6M19 2v6" /></>)
export const IconMore = ({ size = 22 }: P) => svg(size, <><circle cx="5" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="19" cy="12" r="1.6" fill="currentColor" /></>)
export const IconSmile = ({ size = 20 }: P) => svg(size, <><circle cx="12" cy="12" r="9" /><path d="M8.5 14.5s1.3 1.8 3.5 1.8 3.5-1.8 3.5-1.8M9 9.5h.01M15 9.5h.01" /></>)
export const IconCheck = ({ size = 20 }: P) => svg(size, <path d="M5 12.5l4.5 4.5L19 7.5" />)
export const IconCamera = ({ size = 22 }: P) => svg(size, <><path d="M4 7h3l2-3h6l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="4" /></>)
export const IconImage = ({ size = 22 }: P) => svg(size, <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 17l-5-5-9 8" /></>)
export const IconQr = ({ size = 20 }: P) => svg(size, <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3M21 14v.01M14 21h.01M17.5 21H21v-3.5" /></>)
export const IconScan = ({ size = 20 }: P) => svg(size, <><path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3" /><path d="M7 12h10" /></>)
export const IconGift = ({ size = 22 }: P) => svg(size, <><rect x="3" y="8" width="18" height="4" rx="1" /><path d="M5 12v9h14v-9M12 8v13" /><path d="M12 8S10.5 3 8 3a2.5 2.5 0 0 0 0 5M12 8s1.5-5 4-5a2.5 2.5 0 0 1 0 5" /></>)
export const IconCalendar = ({ size = 18 }: P) => svg(size, <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>)
export const IconCalendarPlus = ({ size = 24 }: P) => svg(size, <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M12 12.8v5.4M9.3 15.5h5.4" /></>)
export const IconSun = ({ size = 18 }: P) => svg(size, <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>)
export const IconPinMap = ({ size = 18 }: P) => svg(size, <><path d="M12 22s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="10" r="2.5" /></>)
export const IconUsers = ({ size = 20 }: P) => svg(size, <><circle cx="9" cy="8" r="3.5" /><path d="M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c2.4.6 4 2.4 4 5.2" /></>)
export const IconReply = ({ size = 20 }: P) => svg(size, <><path d="M9 14L4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>)
export const IconChat = ({ size = 24 }: P) => svg(size, <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.8-.8L3 21l1.9-5.2A8.4 8.4 0 0 1 12 3.1a8.4 8.4 0 0 1 9 8.4z" />)
export const IconArrowUp = ({ size = 22 }: P) => svg(size, <><path d="M12 19V5" /><path d="M6 11l6-6 6 6" /></>)
export const IconArrowDown = ({ size = 22 }: P) => svg(size, <><path d="M12 5v14" /><path d="M6 13l6 6 6-6" /></>)
export const IconDownload = ({ size = 22 }: P) => svg(size, <><path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M4 19h16" /></>)
export const IconText = ({ size = 22 }: P) => svg(size, <path d="M4 6h16M4 10.7h16M4 15.3h16M4 20h9" />)
export const IconEye = ({ size = 22 }: P) => svg(size, <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>)
export const IconEyeOff = ({ size = 22 }: P) => svg(size, <><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.7 3.6M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /><path d="M2 2l20 20" /></>)
export const IconPlay = ({ size = 22 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.5-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5z" fill="currentColor" /></svg>
)
export const IconPause = ({ size = 22 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden><rect x="5.5" y="4" width="4.5" height="16" rx="1.4" fill="currentColor" /><rect x="14" y="4" width="4.5" height="16" rx="1.4" fill="currentColor" /></svg>
)
export const IconRecStop = ({ size = 22 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden><rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor" /></svg>
)
export const IconMic = ({ size = 22 }: P) => svg(size, <><rect x="9" y="2.5" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0" /><path d="M12 18v3.5" /></>)
export const IconApps = ({ size = 24 }: P) => svg(size, <><rect x="4" y="4" width="6.5" height="6.5" rx="1.8" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.8" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.8" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.8" /></>)
export const IconClock = ({ size = 18 }: P) => svg(size, <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>)
export const IconRepeat = ({ size = 18 }: P) => svg(size, <><path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /></>)
export const IconSpeaker = ({ size = 20 }: P) => svg(size, <><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" /><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.2a8.2 8.2 0 0 1 0 11.6" /></>)
export const IconStop = ({ size = 20 }: P) => svg(size, <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />)
/** Annonces des admins */
export const IconMegaphone = ({ size = 22 }: P) => svg(size, <><path d="M3 10v4a1 1 0 0 0 1 1h3l9 4V5L7 9H4a1 1 0 0 0-1 1z" /><path d="M19.5 9a4 4 0 0 1 0 6M8 15l1.5 5H12l-1.3-4" /></>)
