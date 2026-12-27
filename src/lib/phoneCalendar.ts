import type { CalEvent } from './supabase'
import { spanOf } from './tools'

/**
 * Ajout d'un événement au calendrier du téléphone.
 * Une PWA ne peut pas écrire dans le calendrier en silence : on ouvre Google Agenda (lien d'ajout)
 * ou un fichier .ics (autres agendas), et la personne confirme l'ajout dans l'appli calendrier.
 */
export type PhoneCal = 'google' | 'ics'
type Ev = Pick<CalEvent, 'id' | 'title' | 'day' | 'end_day' | 'at_time' | 'place' | 'repeat' | 'repeat_until' | 'notes'>

const KEY = 'phone-cal'
/** Réglage de cet appareil : ajout automatique au « Je viens » (null = désactivé, par défaut) */
export const getAutoPhoneCal = (): PhoneCal | null => { const v = localStorage.getItem(KEY); return v === 'google' || v === 'ics' ? v : null }
export const setAutoPhoneCal = (v: PhoneCal | null) => { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY) }

const compact = (ymd: string) => ymd.replace(/-/g, '')
const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00`); d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const hms = (t: string) => { const [h = '00', m = '00', s = '00'] = t.split(':'); return `${h.padStart(2, '0')}${m.padStart(2, '0')}${s.slice(0, 2).padStart(2, '0')}` }
/** heure + 1 h (sans passer minuit : 23h30 → 23h59) */
const plusHour = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h >= 23 ? '235900' : `${String(h + 1).padStart(2, '0')}${String(m).padStart(2, '0')}00`
}

/**
 * Début et fin, heure locale « flottante » (le calendrier du téléphone la lit dans son fuseau).
 * Sans heure : journée entière, fin exclusive (lendemain du dernier jour).
 * Avec heure : 1 h sur un jour ; sur plusieurs jours, jusqu'à la fin du dernier jour.
 */
export function eventSpan(e: Ev) {
  const last = addDays(e.day, spanOf(e))
  if (!e.at_time) return { allDay: true, start: compact(e.day), end: compact(addDays(last, 1)) }
  const start = `${compact(e.day)}T${hms(e.at_time)}`
  const end = last > e.day ? `${compact(last)}T235900` : `${compact(e.day)}T${plusHour(e.at_time)}`
  return { allDay: false, start, end }
}

const FREQ = { day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' } as const
/** Règle de récurrence (RFC 5545), UNTIL du même type que le début ; null si pas de récurrence */
export function rrule(e: Ev) {
  if (!e.repeat) return null
  const until = e.repeat_until ? `;UNTIL=${compact(e.repeat_until)}${e.at_time ? 'T235959' : ''}` : ''
  // 29 février : dernier jour de février, sinon le calendrier du téléphone saute les années non bissextiles
  const leap = e.repeat === 'year' && e.day.endsWith('-02-29') ? ';BYMONTH=2;BYMONTHDAY=-1' : ''
  return `RRULE:FREQ=${FREQ[e.repeat]}${leap}${until}`
}

/** Lien d'ajout Google Agenda (ouvre l'appli Agenda sur Android, sinon le site) */
export function googleUrl(e: Ev, link?: string) {
  const s = eventSpan(e)
  const p = new URLSearchParams({ action: 'TEMPLATE', text: e.title, dates: `${s.start}/${s.end}` })
  if (!s.allDay) p.set('ctz', Intl.DateTimeFormat().resolvedOptions().timeZone)
  if (e.place) p.set('location', e.place)
  const details = [e.notes, link && `Dans LePtiGrp : ${link}`].filter(Boolean).join('\n\n')
  if (details) p.set('details', details)
  const r = rrule(e); if (r) p.set('recur', r)
  return `https://calendar.google.com/calendar/render?${p}`
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
/** Coupe les lignes à 75 octets (RFC 5545), sans couper un caractère en deux */
function fold(line: string) {
  const out: string[] = []; let cur = ''; let n = 0
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length
    if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; n = 0 }
    cur += ch; n += b
  }
  out.push(cur)
  return out.join('\r\n ')
}

/** Un événement au format iCalendar (UID stable : le réimporter met à jour au lieu de doubler) */
function vevent(e: Ev, link: string | undefined, now: Date) {
  const s = eventSpan(e)
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  return [
    'BEGIN:VEVENT',
    `UID:${e.id}@leptigrp`,
    `DTSTAMP:${stamp}`,
    s.allDay ? `DTSTART;VALUE=DATE:${s.start}` : `DTSTART:${s.start}`,
    s.allDay ? `DTEND;VALUE=DATE:${s.end}` : `DTEND:${s.end}`,
    `SUMMARY:${esc(e.title)}`,
    ...(e.place ? [`LOCATION:${esc(e.place)}`] : []),
    ...(e.notes || link ? [`DESCRIPTION:${esc([e.notes, link && `Dans LePtiGrp : ${link}`].filter(Boolean).join('\n\n'))}`] : []),
    ...(link ? [`URL:${link}`] : []),
    ...(rrule(e) ? [rrule(e)!] : []),
    'END:VEVENT',
  ]
}
/** Fichier .ics de plusieurs événements */
export function buildIcsAll(items: { e: Ev; link?: string }[], now = new Date()) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LePtiGrp//Calendrier//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    ...items.flatMap(({ e, link }) => vevent(e, link, now)),
    'END:VCALENDAR',
  ]
  return lines.map(fold).join('\r\n') + '\r\n'
}
export const buildIcs = (e: Ev, link?: string, now = new Date()) => buildIcsAll([{ e, link }], now)

function download(ics: string, name: string) {
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * Exporte plusieurs événements d'un coup. À appeler directement dans le geste (clic).
 * iPhone : une appli de l'écran d'accueil ne télécharge pas de fichier de façon fiable → feuille de partage.
 * Ailleurs : fichier téléchargé, à ouvrir avec l'appli calendrier.
 */
export async function exportCalendar(items: { e: Ev; link?: string }[], ios: boolean): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const ics = buildIcsAll(items), name = 'leptigrp-calendrier.ics'
  const files = [new File([ics], name, { type: 'text/calendar' })]
  if (ios && navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); return 'shared' }
    catch (err) { if ((err as Error).name === 'AbortError') return 'cancelled' }
  }
  download(ics, name)
  return 'downloaded'
}

/**
 * Ouvre l'ajout dans le calendrier du téléphone. À appeler DIRECTEMENT dans le geste (clic),
 * avant tout await : sinon le navigateur bloque l'ouverture.
 */
export function addToPhoneCalendar(e: Ev, how: PhoneCal) {
  const link = `${location.origin}/calendar/${e.id}`
  if (how === 'google') { window.open(googleUrl(e, link), '_blank', 'noopener'); return }
  download(buildIcs(e, link), `${e.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 40) || 'evenement'}.ics`)
}
