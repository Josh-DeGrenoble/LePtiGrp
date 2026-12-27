import { useEffect, useState } from 'react'
import { supabase, type CalEvent, type Poll, type Claim, type Profile, type Repeat, type Shared } from './supabase'
import { readCache, writeCache } from './network'
import { dbWrite, flushWrites } from './offlineDb'
import { isRatedChoice, pollEmoji } from './polls'

/** Les outils du menu ▽ : même logique de partage, de liste et de création */
export type ToolKind = 'notes' | 'accounts' | 'polls' | 'calendar' | 'santa'

type Row = Shared & Record<string, unknown>

/** Nombre au début de la quantité demandée (« 3 », « 2,5 kg »), sinon null */
export const wanted = (q: string | null) => { const n = parseFloat((q ?? '').replace(',', '.')); return n > 0 ? n : null }

/**
 * État d'un élément de pense-bête selon les prises : fait quand quelqu'un s'en occupe sans quantité,
 * ou quand la somme des prises atteint la quantité demandée.
 */
export function itemStatus(quantity: string | null, claims: Claim[] = [], kind = 'take') {
  // « restant » (ex. 25 % de shampoing) : pas de quantité à se partager, une coche suffit
  const want = kind === 'take' ? wanted(quantity) : null
  const got = claims.reduce((s, c) => s + Number(c.qty ?? 0), 0)
  const done = claims.length > 0 && (want === null || got >= want || claims.some((c) => c.qty === null))
  return { want, got, done, left: want !== null ? Math.max(0, want - got) : null }
}

const short = (at: string) => at.slice(0, 5).replace(':', 'h').replace(/h00$/, 'h')
/** « 5 – 8 déc. », « 30 déc. – 2 janv. » : début et fin sans jour de la semaine, mois et année répétés seulement s'ils changent */
export function dateRange(day: string, end: string, { weekday: _, ...opts }: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) {
  const [a, b] = [new Date(`${day}T12:00:00`), new Date(`${end}T12:00:00`)]
  const sameYear = day.slice(0, 4) === end.slice(0, 4)
  const from: Intl.DateTimeFormatOptions = day.slice(0, 7) === end.slice(0, 7) ? { day: 'numeric' } : { ...opts, ...(sameYear && { year: undefined }) }
  return `${a.toLocaleDateString('fr-FR', from)} – ${b.toLocaleDateString('fr-FR', opts)}`
}
/** « Sam. 5 déc. à 20h », ou « 5 – 7 déc., dès 20h » sur plusieurs jours */
export function eventWhen(day: string, at: string | null, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }, end?: string | null) {
  if (end && end > day) return dateRange(day, end, opts) + (at ? `, dès ${short(at)}` : '')
  const s = new Date(`${day}T12:00:00`).toLocaleDateString('fr-FR', opts)
  return s.charAt(0).toUpperCase() + s.slice(1) + (at ? ` à ${short(at)}` : '')
}

export const REPEATS: [Repeat, string][] = [['day', 'Chaque jour'], ['week', 'Chaque semaine'], ['month', 'Chaque mois'], ['year', 'Chaque année']]
export const repeatLabel = (e: Pick<CalEvent, 'repeat' | 'repeat_until'>) => {
  if (!e.repeat) return ''
  const r = REPEATS.find(([k]) => k === e.repeat)![1]
  return e.repeat_until ? `${r} jusqu'au ${new Date(`${e.repeat_until}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}` : r
}
export const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
type Occ = Pick<CalEvent, 'day' | 'end_day' | 'repeat' | 'repeat_until'>
const addDays = (k: string, n: number) => { const d = new Date(`${k}T12:00:00`); d.setDate(d.getDate() + n); return ymdOf(d) }
/** Nombre de jours en plus du 1er (0 = un seul jour) */
export const spanOf = (e: Pick<CalEvent, 'day' | 'end_day'>) =>
  e.end_day && e.end_day > e.day ? Math.round((+new Date(`${e.end_day}T12:00:00`) - +new Date(`${e.day}T12:00:00`)) / 864e5) : 0
/** Une occurrence de l'événement commence-t-elle ce jour-là (AAAA-MM-JJ), récurrence comprise ? */
function startsOn(e: Occ, day: string) {
  if (day < e.day || (e.repeat_until && day > e.repeat_until)) return false
  if (!e.repeat) return day === e.day
  const [a, b] = [new Date(`${e.day}T12:00:00`), new Date(`${day}T12:00:00`)]
  switch (e.repeat) {
    case 'day': return true
    case 'week': return Math.round((+b - +a) / 864e5) % 7 === 0
    case 'month': return a.getDate() === b.getDate()
    // né un 29 février : le 28 les années non bissextiles
    case 'year': return a.getMonth() === b.getMonth() && Math.min(a.getDate(), new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate()) === b.getDate()
  }
}
/** 1er jour de l'occurrence qui couvre ce jour-là (plusieurs jours compris), ou null */
export function occurrenceStart(e: Occ, day: string) {
  for (let k = 0; k <= spanOf(e); k++) { const s = addDays(day, -k); if (startsOn(e, s)) return s }
  return null
}
/** L'événement a-t-il lieu ce jour-là (AAAA-MM-JJ), récurrence et plusieurs jours compris ? */
export const occursOn = (e: Occ, day: string) => occurrenceStart(e, day) !== null
/** 1er jour de la prochaine occurrence pas encore finie à `from` (AAAA-MM-JJ), ou null */
export function nextOccurrence(e: Occ, from: string) {
  const span = spanOf(e)
  if (!e.repeat) return addDays(e.day, span) >= from ? e.day : null
  const start = addDays(from, -span)
  const d = new Date(`${(e.day > start ? e.day : start)}T12:00:00`)
  for (let i = 0; i < 370 + span; i++, d.setDate(d.getDate() + 1)) {
    const k = ymdOf(d)
    if (e.repeat_until && k > e.repeat_until) return null
    if (startsOn(e, k)) return k
  }
  return null
}
/** Dernier jour d'une occurrence qui commence le `start` */
export const occurrenceEnd = (e: Pick<CalEvent, 'day' | 'end_day'>, start: string) => addDays(start, spanOf(e))

export type Bar<E> = { e: E; week: number; col: number; len: number; first: boolean; last: boolean; lane: number }
/**
 * Traits des événements de plusieurs jours dans la grille d'un mois (`cells` : jours AAAA-MM-JJ depuis un lundi, null = case vide).
 * `cols` : nombre de jours par ligne (7 ; toute la longueur pour la barre des jours de l'accueil).
 * Un trait par semaine et par occurrence, sur `lanes` lignes au plus ; ceux qui ne tiennent pas ne sont pas renvoyés.
 */
export function monthBars<E extends Occ>(cells: (string | null)[], events: E[], cols = 7, lanes = 2): Bar<E>[] {
  const long = events.filter((e) => spanOf(e) > 0)
  const out: Bar<E>[] = []
  for (let week = 0; week * cols < cells.length; week++) {
    const bars: (Bar<E> & { start: string })[] = []
    for (const e of long) cells.slice(week * cols, week * cols + cols).forEach((d, col) => {
      const start = d && occurrenceStart(e, d)
      if (!start) return
      const prev = bars[bars.length - 1], last = occurrenceEnd(e, start) === d
      if (prev?.e === e && prev.start === start) { prev.len++; prev.last = last }
      else bars.push({ e, week, col, len: 1, first: start === d, last, lane: 0, start })
    })
    const free = Array<number>(lanes).fill(0) // 1re colonne libre de chaque ligne
    for (const { start: _, ...b } of bars.sort((a, b) => a.col - b.col || b.len - a.len)) {
      const lane = free.findIndex((c) => c <= b.col)
      if (lane < 0) continue
      free[lane] = b.col + b.len
      out.push({ ...b, lane })
    }
  }
  return out
}

export const euro = (n: number) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })

export const TOOLS: Record<ToolKind, {
  table: string; label: string; newTitle: string; placeholder: string; field: 'name' | 'question' | 'title'; select: string; summary: (r: Row) => string
}> = {
  notes: {
    table: 'lists', label: 'Pense-bête', newTitle: 'Nouveau pense-bête', placeholder: 'Nom du pense-bête', field: 'name',
    select: '*, list_items(*, list_claims(*))',
    summary: (r) => {
      const items = r.list_items as { quantity: string | null; qty_kind?: string; list_claims: Claim[] }[]
      const left = items.filter((i) => !itemStatus(i.quantity, i.list_claims, i.qty_kind).done).length
      return !items.length ? 'Vide' : left ? `${left} à faire` : 'Tout est coché'
    },
  },
  accounts: {
    table: 'ledgers', label: 'Comptes', newTitle: 'Nouveaux comptes', placeholder: 'Nom (ex. : Week-end à Annecy)', field: 'name',
    select: '*, expenses(*)',
    summary: (r) => {
      const total = (r.expenses as { amount: number }[]).reduce((s, e) => s + Number(e.amount), 0)
      return total ? `${euro(total)} au total` : 'Aucune dépense'
    },
  },
  calendar: {
    table: 'events', label: 'Calendrier', newTitle: 'Nouvel événement', placeholder: "Nom (ex. : Resto d'anniv)", field: 'title',
    select: '*, event_replies(user_id, going)',
    summary: (r) => {
      const yes = (r.event_replies as { going: boolean }[]).filter((x) => x.going).length
      return eventWhen(String(r.day), r.at_time as string | null, undefined, r.end_day as string | null) + (yes ? ` · ${yes} ✓` : '')
    },
  },
  santa: {
    table: 'santas', label: 'Père Noël secret', newTitle: 'Nouveau Père Noël secret', placeholder: 'Nom (ex. : Noël en famille)', field: 'title',
    select: '*, santa_players(santa_id, user_id, wish, at), santa_guests(id, santa_id, name, at)',
    summary: (r) => {
      const n = (r.santa_players as unknown[]).length + (r.santa_guests as unknown[]).length
      return r.drawn_at ? 'Tirage fait 🎁' : `${n} participant${n > 1 ? 's' : ''}`
    },
  },
  polls: {
    table: 'polls', label: 'Sondage', newTitle: 'Nouveau sondage', placeholder: 'Ta question', field: 'question',
    select: '*, poll_votes(*), poll_answers(*), poll_choice_votes(*)',
    summary: (r) => {
      if (r.kind && r.kind !== 'choice') {
        const n = ((r.poll_answers ?? []) as unknown[]).length
        return n ? `${n} réponse${n > 1 ? 's' : ''}` : 'Aucune réponse'
      }
      const n = new Set(isRatedChoice(r as unknown as Poll) ? ((r.poll_choice_votes ?? []) as { voter: string }[]).map((v) => v.voter)
        : (r.poll_votes as { user_id: string }[]).map((v) => v.user_id)).size
      return n ? `${n} votant${n > 1 ? 's' : ''}` : 'Aucun vote'
    },
  },
}

/** Élément d'un outil, résumé pour les listes et le menu */
/** `next` (calendrier) : prochaine date de l'événement (AAAA-MM-JJ), récurrence comprise ; null s'il est passé */
export type ToolItem = Shared & { title: string; summary: string; next?: string | null; emoji?: string }

export const cachedTools = (k: ToolKind) => readCache<ToolItem[]>(`tools:${k}`, [])

export async function loadTools(k: ToolKind): Promise<ToolItem[]> {
  await flushWrites()
  const t = TOOLS[k]
  const { data, error } = await supabase.from(t.table).select(t.select).order('created_at', { ascending: false })
  if (error) throw error
  const items = (data as unknown as Row[]).map((r) => ({
    id: r.id, owner_id: r.owner_id, conversation_id: r.conversation_id, participants: r.participants, created_at: r.created_at,
    title: String(r[t.field]), summary: t.summary(r),
    ...(k === 'calendar' ? { next: nextOccurrence(r as unknown as CalEvent, ymdOf(new Date())) } : {}),
    ...(k === 'polls' ? { emoji: pollEmoji(r as unknown as Poll) } : {}),
  }))
  writeCache(`tools:${k}`, items)
  keepOffline(k, data as unknown as Row[])
  return items
}

/**
 * Garde le contenu de chaque élément sur le téléphone (même jamais ouvert) :
 * hors ligne, il s'ouvre en lecture seule avec ces données (mêmes clés de cache que les pages).
 */
function keepOffline(k: ToolKind, rows: Row[]) {
  try {
    for (const r of rows) {
      const { id } = r
      if (k === 'notes') { const { list_items, ...l } = r; writeCache(`list:${id}`, l); writeCache(`items:${id}`, list_items ?? []) }
      if (k === 'accounts') {
        const { expenses, ...l } = r
        const at = (e: { spent_at?: string | null; created_at: string }) => e.spent_at ?? e.created_at
        writeCache(`ledger:${id}`, l)
        writeCache(`expenses:${id}`, [...((expenses ?? []) as { spent_at?: string | null; created_at: string }[])].sort((a, b) => at(b).localeCompare(at(a))))
      }
      if (k === 'calendar') {
        const { event_replies, event_files: _f, ...e } = r
        writeCache(`event:${id}`, e)
        writeCache(`event-replies:${id}`, ((event_replies ?? []) as object[]).map((x) => ({ ...x, event_id: id })))
      }
      if (k === 'santa') {
        const { santa_players, santa_guests, ...e } = r
        writeCache(`santa:${id}`, e)
        const byDate = (l: unknown) => [...((l ?? []) as { at?: string }[])].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? '')).map(({ at: _a, ...p }) => p)
        writeCache(`santa-players:${id}`, byDate(santa_players))
        writeCache(`santa-guests:${id}`, byDate(santa_guests))
      }
      if (k === 'polls') { const { poll_votes, poll_answers, poll_choice_votes, ...p } = r; writeCache(`poll:${id}`, p); writeCache(`votes:${id}`, poll_votes ?? []); writeCache(`answers:${id}`, poll_answers ?? []); writeCache(`cvotes:${id}`, poll_choice_votes ?? []) }
    }
  } catch { /* stockage plein : tant pis pour le hors ligne */ }
}

/** Choix du partage à la création */
export type Share = { mode: 'me' | 'conv' | 'free'; conv: string | null; ids: string[] }

export async function createTool(k: ToolKind, fields: Record<string, unknown>, share: Share, me: string) {
  if (share.mode !== 'me' && !navigator.onLine) throw new Error('Pas de réseau : seul un élément perso (Moi seul) peut être créé hors ligne.')
  const row = {
    id: crypto.randomUUID(), ...fields,
    conversation_id: share.mode === 'conv' ? share.conv : null,
    participants: share.mode === 'free' ? [me, ...share.ids] : [me],
  }
  const { data, error } = await dbWrite({ table: TOOLS[k].table, op: 'insert', values: row })
  if (error) throw error
  const item = (data ?? { ...row, owner_id: me, created_at: new Date().toISOString() }) as Shared & Record<string, unknown>
  // visible tout de suite, même hors ligne
  writeCache(`tools:${k}`, [{ ...item, title: String(item[TOOLS[k].field]), summary: '' }, ...cachedTools(k).filter((t) => t.id !== item.id)])
  if (k === 'calendar') {
    writeCache(`event:${item.id}`, item)
    writeCache('calendar', [...readCache<unknown[]>('calendar', []), { ...item, event_replies: [] }])
  }
  return item as Shared
}

/** Oublie un outil supprimé (listes en cache) */
export function forgetTool(k: ToolKind, id: string) {
  writeCache(`tools:${k}`, cachedTools(k).filter((t) => t.id !== id))
  if (k === 'calendar') writeCache('calendar', readCache<{ id: string }[]>('calendar', []).filter((e) => e.id !== id))
}

/** Outil partagé (conv ou amis choisis) : il faut du réseau pour l'ouvrir */
export const isShared = (i: Pick<Shared, 'conversation_id' | 'participants'>) => !!i.conversation_id || (i.participants?.length ?? 0) > 1

/** Les personnes qui partagent un outil : membres de la conv, ou participants */
export function usePeople(item: Pick<Shared, 'conversation_id' | 'participants'> | null) {
  const key = item ? item.conversation_id ?? item.participants.join() : ''
  const [people, setPeople] = useState<Profile[]>(() => readCache<Profile[]>(`people:${key}`, []))
  useEffect(() => {
    if (!item) return
    const q = item.conversation_id
      ? supabase.from('members').select('profiles(*)').eq('conversation_id', item.conversation_id)
        .then(({ data }) => (data as unknown as { profiles: Profile }[] | null)?.map((m) => m.profiles).filter(Boolean))
      : supabase.from('profiles').select('*').in('id', item.participants).then(({ data }) => data as Profile[] | null)
    q.then((p) => { if (p) { setPeople(p); writeCache(`people:${key}`, p) } })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return people
}

/** Profils cités (dépenses, prises) mais plus parmi les gens de l'outil : comptes supprimés, anciens membres */
export function useGhosts(people: Profile[], ids: string[]) {
  const missing = [...new Set(ids)].filter((id) => !people.some((p) => p.id === id)).sort().join()
  const [ghosts, setGhosts] = useState<Profile[]>([])
  useEffect(() => {
    if (!missing || !people.length) return setGhosts([])
    supabase.from('profiles').select('*').in('id', missing.split(',')).then(({ data }) => setGhosts((data as Profile[] | null) ?? []))
  }, [missing]) // eslint-disable-line react-hooks/exhaustive-deps
  return ghosts
}
